import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query } from '../../config/database';

export const searchCandidatesTool = createTool({
  id: 'search-candidates',
  description: `Search and filter candidates from the recruiter's data bank.

USE WHEN: recruiter asks to find, list, show, or filter candidates. THIS IS THE DEFAULT TOOL FOR MOST QUESTIONS. Examples:
- "Find React developers" → skills: ["React"]
- "Show QA candidates" → roleKeyword: "QA"
- "Testing experience" → roleKeyword: "test"
- "QA and testing" → roleKeyword: "QA"
- "DevOps engineers" → roleKeyword: "DevOps"
- "Frontend developers" → roleKeyword: "frontend"
- "SDET candidates" → roleKeyword: "SDET"
- "Senior devs in USA" → experienceLevel: "senior", location: "USA"
- "All candidates" → no filters, just pass userId
- "Top 5 by match score" → sortBy: "match_score", limit: 5
- "Who has Angular AND Node.js?" → skills: ["Angular", "Node.js"]
- "Show shortlisted candidates" → status: "shortlisted"
- "Candidates with experience in [role/domain]" → roleKeyword: "[role/domain]"

DO NOT USE WHEN:
- Recruiter asks about a specific person by name → use getCandidateDetail
- Recruiter wants to compare candidates → use compareCandidates
- Recruiter asks "how many" or statistics → use getStats
- Recruiter asks about PURELY subjective qualities like "good leader", "strong communicator" → use semanticSearch

RETURNS: list of candidates with name, title, matchScore, skills, resumeUrl.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    positionId: z.string().nullable().optional().describe('Position ID. Only pass if user selected a position or mentioned one. Pass null if not specified.'),
    skills: z.array(z.string()).nullable().optional().describe('Skill names to filter by. Only pass if user explicitly mentions skills. Pass null if not specified.'),
    roleKeyword: z.string().nullable().optional().describe('Job role/title keyword. E.g. "QA", "frontend", "DevOps", "SDET". Only pass if user asks about a role/domain.'),
    minExperience: z.number().nullable().optional().describe('Min years of experience. Only pass if user explicitly mentions years.'),
    experienceLevel: z.enum(['junior', 'mid', 'senior', 'lead']).nullable().optional().describe('Only pass if user explicitly says junior/mid/senior/lead.'),
    location: z.string().nullable().optional().describe('Only pass if user explicitly mentions a location.'),
    status: z.enum(['new', 'reviewed', 'shortlisted', 'rejected']).nullable().optional().describe('Only pass if user explicitly asks about status.'),
    sortBy: z.enum(['match_score', 'experience', 'name']).nullable().optional().describe('Default: match_score'),
    limit: z.number().nullable().optional().describe('Default: 10'),
  }),
  execute: async ({ context }) => {
    console.log('[search-candidates] Input:', JSON.stringify(context));
    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    // Always filter by user
    conditions.push(`cp.user_id = $${idx++}`);
    params.push(context.userId);

    // Position scope
    if (context.positionId) {
      conditions.push(`cp.position_id = $${idx++}`);
      params.push(context.positionId);
    }

    // Helper: treat empty strings, empty arrays, 0, null, undefined as "not provided"
    const has = (v: any) => v !== null && v !== undefined && v !== '' && v !== 0 && !(Array.isArray(v) && v.length === 0);

    // Skills — must have ALL listed skills
    if (has(context.skills)) {
      conditions.push(`c.id IN (
        SELECT cs2.candidate_id FROM candidate_skills cs2
        JOIN skills s2 ON s2.id = cs2.skill_id
        WHERE LOWER(s2.name) = ANY($${idx++})
        GROUP BY cs2.candidate_id
        HAVING COUNT(DISTINCT LOWER(s2.name)) = $${idx++}
      )`);
      params.push(context.skills!.map(s => s.toLowerCase()));
      params.push(context.skills!.length);
    }

    // Role keyword — searches ONLY job titles (current + work history)
    if (has(context.roleKeyword)) {
      const p = `%${context.roleKeyword!.toLowerCase()}%`;
      conditions.push(`(
        LOWER(c.current_title) LIKE $${idx} OR
        c.id IN (SELECT ce.candidate_id FROM candidate_experience ce WHERE LOWER(ce.title) LIKE $${idx})
      )`);
      params.push(p);
      idx++;
    }

    if (has(context.minExperience)) {
      conditions.push(`c.total_experience >= $${idx++}`);
      params.push(context.minExperience);
    }

    if (has(context.experienceLevel)) {
      conditions.push(`c.experience_level = $${idx++}`);
      params.push(context.experienceLevel);
    }

    if (has(context.location)) {
      conditions.push(`LOWER(c.location) LIKE $${idx++}`);
      params.push(`%${context.location!.toLowerCase()}%`);
    }

    if (has(context.status)) {
      conditions.push(`cp.status = $${idx++}`);
      params.push(context.status);
    }

    const where = 'WHERE ' + conditions.join(' AND ');
    const sortMap: Record<string, string> = {
      match_score: 'match_score DESC NULLS LAST',
      experience: 'total_experience DESC NULLS LAST',
      name: 'full_name ASC',
    };

    const sql = `
      SELECT * FROM (
        SELECT DISTINCT ON (c.id)
          c.id, c.full_name, c.email, c.current_title, c.location,
          c.total_experience, c.experience_level,
          cp.match_score, cp.ai_summary, cp.status AS position_status,
          cp.resume_url, p.title AS position_title,
          COALESCE(
            (SELECT jsonb_agg(jsonb_build_object('name', s.name, 'years', cs.years) ORDER BY cs.years DESC NULLS LAST)
             FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
             WHERE cs.candidate_id = c.id), '[]'::jsonb
          ) AS skills
        FROM candidates c
        INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
        LEFT JOIN positions p ON p.id = cp.position_id
        ${where}
        ORDER BY c.id, cp.match_score DESC NULLS LAST
      ) AS deduped
      ORDER BY ${sortMap[context.sortBy || 'match_score']}
      LIMIT ${context.limit || 10}
    `;

    try {
      const rows = await query(sql, params);
      return {
        count: rows.length,
        candidates: rows.map((r: any) => ({
          id: r.id, name: r.full_name, email: r.email, title: r.current_title,
          location: r.location, experience: r.total_experience,
          experienceLevel: r.experience_level, matchScore: r.match_score,
          summary: r.ai_summary, status: r.position_status,
          resumeUrl: r.resume_url, positionTitle: r.position_title, skills: r.skills,
        })),
      };
    } catch (err: any) {
      console.error('[search-candidates] Error:', err.message);
      return { error: err.message, count: 0, candidates: [] };
    }
  },
});
