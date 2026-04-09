import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query } from '../../config/database';

export const getPositionTool = createTool({
  id: 'get-position',
  description: `Find positions by name or list all positions.

USE WHEN: recruiter mentions a position by title (not ID), or asks about positions. Examples:
- "Software engineer position" → titleKeyword: "software engineer"
- "What positions do we have?" → listAll: true
- "Full stack developer role" → titleKeyword: "full stack"
- "How many positions?" → listAll: true

Returns position IDs which you can pass to other tools (searchCandidates, getStats, etc.)

DO NOT USE WHEN:
- Recruiter asks about candidates → use searchCandidates`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    titleKeyword: z.string().optional().describe('Position title to search for'),
    listAll: z.boolean().optional().describe('Set true to list all positions'),
  }),
  execute: async ({ context }) => {
    if (context.listAll || !context.titleKeyword) {
      const rows = await query(
        `SELECT p.id, p.title, p.status, p.department, p.location, p.created_at,
                COUNT(cp.id) AS resume_count,
                COUNT(cp.id) FILTER (WHERE cp.status = 'shortlisted') AS shortlisted_count,
                ROUND(AVG(cp.match_score), 1) AS avg_score
         FROM positions p
         LEFT JOIN candidate_positions cp ON cp.position_id = p.id
         WHERE p.user_id = $1
         GROUP BY p.id ORDER BY p.created_at DESC`,
        [context.userId]
      );
      return { count: rows.length, positions: rows };
    }

    const rows = await query(
      `SELECT p.id, p.title, p.status, p.department, p.location,
              COUNT(cp.id) AS resume_count,
              ROUND(AVG(cp.match_score), 1) AS avg_score
       FROM positions p
       LEFT JOIN candidate_positions cp ON cp.position_id = p.id
       WHERE p.user_id = $1 AND LOWER(p.title) LIKE $2
       GROUP BY p.id ORDER BY p.created_at DESC`,
      [context.userId, `%${context.titleKeyword.toLowerCase()}%`]
    );

    if (rows.length === 0) return { error: `No position found matching "${context.titleKeyword}"` };
    return { count: rows.length, positions: rows };
  },
});
