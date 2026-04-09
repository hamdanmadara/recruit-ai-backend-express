import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query } from '../../config/database';

export const searchByCompanyTool = createTool({
  id: 'search-by-company',
  description: `Find candidates who worked at a specific company.

USE WHEN: recruiter asks about company history. Examples:
- "Who worked at Google?"
- "Anyone from Flipkart?"
- "Candidates from TA Solutions"
- "Who has experience at Microsoft?"

DO NOT USE WHEN:
- Recruiter asks about skills/experience generally → use searchCandidates

RETURNS: candidates who worked at the company, with their role, dates, and match score.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    company: z.string().describe('Company name (partial match)'),
    positionId: z.string().optional().describe('Filter to specific position'),
  }),
  execute: async ({ context }) => {
    const conditions = ['cp.user_id = $1', 'LOWER(ce.company) LIKE $2'];
    const params: any[] = [context.userId, `%${context.company.toLowerCase()}%`];
    let idx = 3;

    if (context.positionId) {
      conditions.push(`cp.position_id = $${idx++}`);
      params.push(context.positionId);
    }

    const rows = await query(`
      SELECT DISTINCT ON (c.id)
        c.id, c.full_name, c.current_title, c.location, c.total_experience,
        ce.title AS role_at_company, ce.company, ce.start_date, ce.end_date, ce.is_current,
        cp.match_score, cp.resume_url
      FROM candidates c
      JOIN candidate_experience ce ON ce.candidate_id = c.id
      INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY c.id, cp.match_score DESC NULLS LAST
    `, params);

    return {
      count: rows.length,
      candidates: rows.map((r: any) => ({
        name: r.full_name, currentTitle: r.current_title, location: r.location,
        experience: r.total_experience, roleAtCompany: r.role_at_company,
        company: r.company, startDate: r.start_date, endDate: r.end_date,
        isCurrent: r.is_current, matchScore: r.match_score, resumeUrl: r.resume_url,
      })),
    };
  },
});
