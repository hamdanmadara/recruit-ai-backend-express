import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query, queryOne } from '../../config/database';

export const getStatsTool = createTool({
  id: 'get-stats',
  description: `Get recruitment statistics and summaries.

USE WHEN: recruiter asks about numbers, counts, averages, or summaries. Examples:
- "How many candidates applied?"
- "What's the average match score?"
- "How many are shortlisted?"
- "Show me stats for this position"
- "What are the most common skills?"

DO NOT USE WHEN:
- Recruiter wants to see candidate details → use searchCandidates or getCandidateDetail
- Recruiter wants to compare candidates → use compareCandidates

RETURNS: total candidates, shortlisted count, scores, top skills.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    positionId: z.string().optional().describe('Get stats for specific position'),
  }),
  execute: async ({ context }) => {
    const conditions = ['cp.user_id = $1'];
    const params: any[] = [context.userId];

    if (context.positionId) {
      conditions.push('cp.position_id = $2');
      params.push(context.positionId);
    }
    const where = conditions.join(' AND ');

    const [stats, positionStats, topSkills] = await Promise.all([
      queryOne(`
        SELECT
          COUNT(DISTINCT cp.candidate_id) AS total_candidates,
          COUNT(DISTINCT cp.candidate_id) FILTER (WHERE cp.status = 'shortlisted') AS shortlisted,
          COUNT(DISTINCT cp.candidate_id) FILTER (WHERE cp.status = 'reviewed') AS reviewed,
          COUNT(DISTINCT cp.candidate_id) FILTER (WHERE cp.status = 'new') AS new_count,
          COUNT(DISTINCT cp.candidate_id) FILTER (WHERE cp.status = 'rejected') AS rejected,
          ROUND(AVG(cp.match_score), 1) AS avg_score,
          MAX(cp.match_score) AS top_score,
          MIN(cp.match_score) AS lowest_score
        FROM candidate_positions cp WHERE ${where}
      `, params),

      queryOne(
        `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'active') AS active
         FROM positions WHERE user_id = $1`,
        [context.userId]
      ),

      query(`
        SELECT s.name, COUNT(DISTINCT cs.candidate_id) AS candidate_count
        FROM candidate_skills cs
        JOIN skills s ON s.id = cs.skill_id
        JOIN candidate_positions cp ON cp.candidate_id = cs.candidate_id
        WHERE ${where}
        GROUP BY s.name ORDER BY candidate_count DESC LIMIT 10
      `, params),
    ]);

    return {
      candidates: {
        total: parseInt(stats?.total_candidates || '0'),
        shortlisted: parseInt(stats?.shortlisted || '0'),
        reviewed: parseInt(stats?.reviewed || '0'),
        new: parseInt(stats?.new_count || '0'),
        rejected: parseInt(stats?.rejected || '0'),
      },
      scores: {
        average: parseFloat(stats?.avg_score || '0'),
        highest: parseFloat(stats?.top_score || '0'),
        lowest: parseFloat(stats?.lowest_score || '0'),
      },
      positions: {
        total: parseInt(positionStats?.total || '0'),
        active: parseInt(positionStats?.active || '0'),
      },
      topSkills: topSkills.map((s: any) => ({ name: s.name, count: parseInt(s.candidate_count) })),
    };
  },
});
