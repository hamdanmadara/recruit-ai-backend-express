import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query } from '../../config/database';

export const compareCandidatesTool = createTool({
  id: 'compare-candidates',
  description: `Compare multiple candidates side by side with detailed profiles.

USE WHEN: recruiter wants to compare candidates. Examples:
- "Compare top 3 candidates"
- "Compare Hamdan and Ravi"
- "Compare all candidates for this position"
- "Side by side comparison"
- "Who is better, Hamdan or Ravi?"

DO NOT USE WHEN:
- Recruiter wants to just list/find candidates → use searchCandidates
- Recruiter asks about one specific person → use getCandidateDetail

RETURNS: side-by-side data with skills, experience, match scores, strengths, gaps for each candidate.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    candidateNames: z.array(z.string()).optional().describe('Candidate names to compare'),
    positionId: z.string().optional().describe('Position ID — gets top candidates if no names given'),
    limit: z.number().optional().describe('Number of top candidates to compare. Default: 3'),
  }),
  execute: async ({ context }) => {
    let candidateIds: string[] = [];

    if (context.candidateNames?.length) {
      for (const name of context.candidateNames) {
        const rows = await query(
          `SELECT DISTINCT c.id FROM candidates c
           INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
           WHERE cp.user_id = $1 AND LOWER(c.full_name) LIKE $2 LIMIT 1`,
          [context.userId, `%${name.toLowerCase()}%`]
        );
        if (rows.length > 0) candidateIds.push((rows[0] as any).id);
      }
    }

    if (candidateIds.length === 0) {
      // Get top candidates by match score
      const filter = context.positionId
        ? { sql: 'WHERE cp.user_id = $1 AND cp.position_id = $2', params: [context.userId, context.positionId] }
        : { sql: 'WHERE cp.user_id = $1', params: [context.userId] };

      const rows = await query(
        `SELECT DISTINCT ON (cp.candidate_id) cp.candidate_id
         FROM candidate_positions cp
         ${filter.sql}
         ORDER BY cp.candidate_id, cp.match_score DESC NULLS LAST`,
        filter.params
      );

      // Re-sort by match score and limit
      const sorted = await query(
        `SELECT cp.candidate_id FROM candidate_positions cp
         ${filter.sql}
         AND cp.candidate_id = ANY($${filter.params.length + 1})
         ORDER BY cp.match_score DESC NULLS LAST
         LIMIT $${filter.params.length + 2}`,
        [...filter.params, rows.map((r: any) => r.candidate_id), context.limit || 3]
      );
      candidateIds = sorted.map((r: any) => r.candidate_id);
    }

    if (candidateIds.length === 0) {
      return { error: 'No candidates found to compare.', candidates: [] };
    }

    // Fetch details for each candidate in parallel
    const candidates = await Promise.all(candidateIds.map(async (cid) => {
      const [candidateRows, skills, education, experience, positionData] = await Promise.all([
        query('SELECT * FROM candidates WHERE id = $1', [cid]),
        query(
          `SELECT s.name, cs.years FROM candidate_skills cs
           JOIN skills s ON s.id = cs.skill_id
           WHERE cs.candidate_id = $1 ORDER BY cs.years DESC NULLS LAST`, [cid]
        ),
        query('SELECT degree, field, institution, end_year FROM candidate_education WHERE candidate_id = $1', [cid]),
        query(
          `SELECT title, company, start_date, end_date, is_current
           FROM candidate_experience WHERE candidate_id = $1 ORDER BY start_date DESC NULLS LAST`, [cid]
        ),
        context.positionId
          ? query(
              `SELECT match_score, ai_summary, strengths, gaps, status, resume_url
               FROM candidate_positions WHERE candidate_id = $1 AND position_id = $2 AND user_id = $3`,
              [cid, context.positionId, context.userId]
            )
          : query(
              `SELECT match_score, ai_summary, strengths, gaps, status, resume_url
               FROM candidate_positions WHERE candidate_id = $1 AND user_id = $2
               ORDER BY match_score DESC NULLS LAST LIMIT 1`,
              [cid, context.userId]
            ),
      ]);

      const c = candidateRows[0] as any;
      const pd = positionData[0] as any;
      if (!c) return null;

      return {
        name: c.full_name, title: c.current_title, location: c.location,
        experience: c.total_experience, experienceLevel: c.experience_level,
        matchScore: pd?.match_score, summary: pd?.ai_summary,
        strengths: pd?.strengths || [], gaps: pd?.gaps || [],
        status: pd?.status, resumeUrl: pd?.resume_url,
        skills: skills.map((s: any) => ({ name: s.name, years: s.years })),
        education: education.map((e: any) => ({ degree: e.degree, field: e.field, institution: e.institution, year: e.end_year })),
        workHistory: experience.map((e: any) => ({ title: e.title, company: e.company, startDate: e.start_date, endDate: e.end_date, isCurrent: e.is_current })),
      };
    }));

    return { count: candidates.filter(Boolean).length, candidates: candidates.filter(Boolean) };
  },
});
