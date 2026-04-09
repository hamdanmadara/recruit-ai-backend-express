import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query, queryOne } from '../../config/database';

export const getCandidateDetailTool = createTool({
  id: 'get-candidate-detail',
  description: `Get the full detailed profile of a specific candidate.

USE WHEN: recruiter asks about a specific person by name. Examples:
- "Tell me about Hamdan"
- "What's Ravi's email?"
- "Show me Hamdan's full profile"
- "What are Hamdan's skills?"
- "Where did Ravi work before?"
- "Download Hamdan's resume"

DO NOT USE WHEN:
- Recruiter wants to search/filter candidates → use searchCandidates
- Recruiter wants to compare multiple candidates → use compareCandidates

RETURNS: full profile with skills, education, work history, certifications, projects, match data, resume link.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    candidateName: z.string().describe('Candidate name to search for (partial match)'),
    positionId: z.string().optional().describe('Position ID for position-specific data'),
  }),
  execute: async ({ context }) => {
    // Find candidate by name within user's data
    const candidate = await queryOne(
      `SELECT c.* FROM candidates c
       INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
       WHERE cp.user_id = $1 AND LOWER(c.full_name) LIKE $2
       LIMIT 1`,
      [context.userId, `%${context.candidateName.toLowerCase()}%`]
    ) as any;

    if (!candidate) return { error: `Candidate "${context.candidateName}" not found in your data.` };

    const [skills, education, experience, certifications, projects] = await Promise.all([
      query(
        `SELECT s.name, s.category, cs.years
         FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
         WHERE cs.candidate_id = $1 ORDER BY cs.years DESC NULLS LAST`,
        [candidate.id]
      ),
      query('SELECT * FROM candidate_education WHERE candidate_id = $1', [candidate.id]),
      query('SELECT * FROM candidate_experience WHERE candidate_id = $1 ORDER BY start_date DESC NULLS LAST', [candidate.id]),
      query('SELECT * FROM candidate_certifications WHERE candidate_id = $1', [candidate.id]),
      query('SELECT * FROM candidate_projects WHERE candidate_id = $1', [candidate.id]),
    ]);

    // Get position-specific data
    const positionData = context.positionId
      ? await queryOne(
          `SELECT cp.*, p.title AS position_title FROM candidate_positions cp
           JOIN positions p ON p.id = cp.position_id
           WHERE cp.candidate_id = $1 AND cp.position_id = $2 AND cp.user_id = $3`,
          [candidate.id, context.positionId, context.userId]
        )
      : await queryOne(
          `SELECT cp.*, p.title AS position_title FROM candidate_positions cp
           JOIN positions p ON p.id = cp.position_id
           WHERE cp.candidate_id = $1 AND cp.user_id = $2
           ORDER BY cp.match_score DESC NULLS LAST LIMIT 1`,
          [candidate.id, context.userId]
        );
    const pd = positionData as any;

    let assessments: any[] = [];
    if (pd) {
      assessments = await query('SELECT * FROM candidate_assessments WHERE candidate_position_id = $1', [pd.id]);
    }

    return {
      name: candidate.full_name, email: candidate.email, phone: candidate.phone,
      location: candidate.location, title: candidate.current_title,
      experience: candidate.total_experience, experienceLevel: candidate.experience_level,
      linkedin: candidate.linkedin_url, github: candidate.github_url, portfolio: candidate.portfolio_url,
      skills: skills.map((s: any) => ({ name: s.name, category: s.category, years: s.years })),
      education: education.map((e: any) => ({ degree: e.degree, field: e.field, institution: e.institution, startYear: e.start_year, endYear: e.end_year })),
      workExperience: experience.map((e: any) => ({ title: e.title, company: e.company, type: e.employment_type, startDate: e.start_date, endDate: e.end_date, isCurrent: e.is_current, description: e.description, location: e.location })),
      certifications: certifications.map((c: any) => ({ name: c.name, issuer: c.issuer, year: c.year })),
      projects: projects.map((p: any) => ({ name: p.name, description: p.description, technologies: p.technologies })),
      positionMatch: pd ? {
        positionTitle: pd.position_title, matchScore: pd.match_score,
        summary: pd.ai_summary, strengths: pd.strengths, gaps: pd.gaps,
        status: pd.status, resumeUrl: pd.resume_url,
      } : null,
      assessments: assessments.map((a: any) => ({ label: a.label, status: a.status })),
    };
  },
});
