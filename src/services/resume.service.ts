import { pool } from '../config/database';
import { uploadFile } from '../config/storage';
import { extractText } from '../utils/fileParser';
import { buildExtractionPrompt, buildMatchPrompt } from '../mastra/prompts/resume-extraction.prompt';
import { generateAndStoreEmbeddings } from './embedding.service';
import { matchAndSaveSkills } from './skill-match.service';

function parseDate(dateStr: string | null): string | null {
  if (!dateStr) return null;
  // Already valid YYYY-MM-DD or YYYY-MM
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(dateStr)) return dateStr;
  // Try native Date parsing
  const parsed = new Date(dateStr);
  if (!isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0];
  // Can't parse — skip it
  return null;
}
import {
  resumeExtractorAgent,
  matchScorerAgent,
  extractedResumeSchema,
  matchScoreSchema,
  ExtractedResume,
  MatchScoreResult,
} from '../mastra/agents/resume-parser.agent';

interface ProcessResumeInput {
  file: {
    buffer: Buffer;
    originalname: string;
    mimetype: string;
  };
  positionId: string;
  userId: string;
  jobDescription: string;
}

interface ProcessedResumeResult {
  candidate: any;
  candidatePosition: any;
  extraction: ExtractedResume;
  matchResult: MatchScoreResult;
}

export async function processResume(input: ProcessResumeInput): Promise<ProcessedResumeResult> {
  const { file, positionId, userId, jobDescription } = input;

  // Step 1: Extract text from file
  const rawText = await extractText(file.buffer, file.mimetype);

  if (!rawText || rawText.length < 50) {
    throw Object.assign(new Error('Could not extract meaningful text from the file'), { statusCode: 400 });
  }

  // Step 2: Upload file to Supabase Storage
  const parts = file.originalname.split('.');
  const ext = parts.length > 1 ? parts.pop() : 'pdf';
  const fileId = Math.random().toString(36).substring(2) + Date.now().toString(36);
  const filePath = `${positionId}/${fileId}.${ext}`;
  const resumeUrl = await uploadFile(filePath, file.buffer, file.mimetype);

  // Step 3: Extract structured data using Mastra agent
  const extractionPrompt = buildExtractionPrompt(rawText);
  const extractionResult = await resumeExtractorAgent.generate(extractionPrompt, {
    structuredOutput: {
      schema: extractedResumeSchema as any,
    },
  });
  const extraction = extractionResult.object as unknown as ExtractedResume;

  // Step 4: Score match against job description
  const matchPrompt = buildMatchPrompt(rawText, jobDescription);
  const matchResult = await matchScorerAgent.generate(matchPrompt, {
    structuredOutput: {
      schema: matchScoreSchema as any,
    },
  });
  const match = matchResult.object as unknown as MatchScoreResult;

  // Step 5: Save everything to DB in a transaction
  const result = await saveToDatabase(extraction, match, rawText, resumeUrl, positionId, userId);

  // Step 6: Generate embeddings for RAG search (non-blocking)
  generateAndStoreEmbeddings(
    result.candidate.id,
    positionId,
    rawText,
    extraction.fullName,
    match.aiSummary
  ).catch((err) => console.error('Embedding generation error:', err.message));

  // Step 7: Match candidate skills against position skills (non-blocking)
  matchAndSaveSkills(
    result.candidate.id,
    result.candidatePosition.id,
    positionId
  ).catch((err) => console.error('Skill matching error:', err.message));

  return { ...result, extraction, matchResult: match };
}

async function saveToDatabase(
  extraction: ExtractedResume,
  match: MatchScoreResult,
  rawText: string,
  resumeUrl: string,
  positionId: string,
  userId: string
) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Check if candidate already exists (by email) for dedup
    let candidate: any = null;
    if (extraction.email) {
      const existing = await client.query('SELECT * FROM candidates WHERE email = $1', [
        extraction.email,
      ]);
      candidate = existing.rows[0] || null;
    }

    // Insert or update candidate
    if (candidate) {
      await client.query(
        `UPDATE candidates SET
           full_name = $1, phone = $2, location = $3, current_title = $4,
           total_experience = $5, experience_level = $6, linkedin_url = $7,
           github_url = $8, portfolio_url = $9, updated_at = NOW()
         WHERE id = $10`,
        [
          extraction.fullName,
          extraction.phone,
          extraction.location,
          extraction.currentTitle,
          extraction.totalExperience,
          extraction.experienceLevel,
          extraction.linkedinUrl,
          extraction.githubUrl,
          extraction.portfolioUrl,
          candidate.id,
        ]
      );
    } else {
      const res = await client.query(
        `INSERT INTO candidates (full_name, email, phone, location, current_title,
           total_experience, experience_level, linkedin_url, github_url, portfolio_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          extraction.fullName,
          extraction.email,
          extraction.phone,
          extraction.location,
          extraction.currentTitle,
          extraction.totalExperience,
          extraction.experienceLevel,
          extraction.linkedinUrl,
          extraction.githubUrl,
          extraction.portfolioUrl,
        ]
      );
      candidate = res.rows[0];
    }

    // Insert candidate_position
    const cpRes = await client.query(
      `INSERT INTO candidate_positions
         (candidate_id, position_id, user_id, resume_url, raw_text, ai_summary,
          match_score, strengths, gaps, status, parsed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'new', NOW())
       ON CONFLICT (candidate_id, position_id) DO UPDATE SET
         resume_url = $4, raw_text = $5, ai_summary = $6, match_score = $7,
         strengths = $8, gaps = $9, parsed_at = NOW(), updated_at = NOW()
       RETURNING *`,
      [
        candidate.id,
        positionId,
        userId,
        resumeUrl,
        rawText,
        match.aiSummary,
        match.matchScore,
        JSON.stringify(match.strengths),
        JSON.stringify(match.gaps),
      ]
    );
    const candidatePosition = cpRes.rows[0];

    // Insert skills — ensure each skill exists in master table, then link
    for (const skill of extraction.skills) {
      const skillRes = await client.query(
        `INSERT INTO skills (name, category) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET category = COALESCE(EXCLUDED.category, skills.category)
         RETURNING id`,
        [skill.name, skill.category]
      );
      const skillId = skillRes.rows[0].id;

      await client.query(
        `INSERT INTO candidate_skills (candidate_id, skill_id, years)
         VALUES ($1, $2, $3)
         ON CONFLICT (candidate_id, skill_id) DO UPDATE SET years = $3`,
        [candidate.id, skillId, skill.years]
      );
    }

    // Insert education
    await client.query('DELETE FROM candidate_education WHERE candidate_id = $1', [candidate.id]);
    for (const edu of extraction.education) {
      await client.query(
        `INSERT INTO candidate_education (candidate_id, degree, field, institution, start_year, end_year, gpa)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [candidate.id, edu.degree, edu.field, edu.institution, edu.startYear, edu.endYear, edu.gpa]
      );
    }

    // Insert experience
    await client.query('DELETE FROM candidate_experience WHERE candidate_id = $1', [candidate.id]);
    for (const exp of extraction.experience) {
      await client.query(
        `INSERT INTO candidate_experience
           (candidate_id, title, company, employment_type, start_date, end_date, description, location, is_current)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          candidate.id,
          exp.title,
          exp.company,
          exp.employmentType,
          parseDate(exp.startDate),
          parseDate(exp.endDate),
          exp.description,
          exp.location,
          exp.isCurrent,
        ]
      );
    }

    // Insert certifications
    await client.query('DELETE FROM candidate_certifications WHERE candidate_id = $1', [candidate.id]);
    for (const cert of extraction.certifications) {
      await client.query(
        `INSERT INTO candidate_certifications (candidate_id, name, issuer, year)
         VALUES ($1, $2, $3, $4)`,
        [candidate.id, cert.name, cert.issuer, cert.year]
      );
    }

    // Insert projects
    await client.query('DELETE FROM candidate_projects WHERE candidate_id = $1', [candidate.id]);
    for (const proj of extraction.projects) {
      await client.query(
        `INSERT INTO candidate_projects (candidate_id, name, description, technologies)
         VALUES ($1, $2, $3, $4)`,
        [candidate.id, proj.name, proj.description, proj.technologies]
      );
    }

    // Insert assessments
    await client.query('DELETE FROM candidate_assessments WHERE candidate_position_id = $1', [
      candidatePosition.id,
    ]);
    for (const assessment of match.assessments) {
      await client.query(
        `INSERT INTO candidate_assessments (candidate_position_id, label, status)
         VALUES ($1, $2, $3)`,
        [candidatePosition.id, assessment.label, assessment.status]
      );
    }

    await client.query('COMMIT');

    return { candidate, candidatePosition };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
