import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query } from '../../config/database';
import { generateEmbedding } from '../../utils/embeddings';
import { INDEX_NAME } from '../../config/vector';

export const hybridSearchTool = createTool({
  id: 'hybrid-search',
  description: `Powerful combined search that uses BOTH semantic meaning AND structured filters in one query. Searches resume embeddings for meaning while filtering by skills, experience, position, etc.

USE WHEN: query needs BOTH meaning-based search AND structured filters. Examples:
- "Find candidates with startup experience who have React"
- "Senior developers who are good at system design"
- "Candidates with leadership skills and 5+ years experience"
- "Someone similar to a full-stack developer who knows AWS"

ALSO USE AS FALLBACK: when searchCandidates returns 0 results, try this tool with the same query as a textQuery — it searches deeper using resume content embeddings.

DO NOT USE WHEN:
- Pure structured query (just skills/experience) → use searchCandidates
- Pure subjective query (just "good leader") → use semanticSearch
- Asking about one specific person → use getCandidateDetail

RETURNS: candidates ranked by combined relevance (semantic similarity + structured match).`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    textQuery: z.string().describe('The natural language part of the search'),
    positionId: z.string().optional().describe('Filter to specific position'),
    skills: z.array(z.string()).optional().describe('Also filter by specific skills'),
    minExperience: z.number().optional().describe('Also filter by minimum experience'),
    location: z.string().optional().describe('Also filter by location'),
    limit: z.number().optional().describe('Max results. Default: 10'),
  }),
  execute: async ({ context }) => {
    console.log('[hybrid-search] Query:', context.textQuery);

    try {
      // Generate embedding for the text query
      const queryVector = await generateEmbedding(context.textQuery);
      const vectorStr = `[${queryVector.join(',')}]`;

      // Build conditions for structured filters
      const conditions: string[] = ['cp.user_id = $1'];
      const params: any[] = [context.userId];
      let idx = 2;

      if (context.positionId) {
        conditions.push(`cp.position_id = $${idx++}`);
        params.push(context.positionId);
      }

      if (context.skills?.length) {
        conditions.push(`c.id IN (
          SELECT cs2.candidate_id FROM candidate_skills cs2
          JOIN skills s2 ON s2.id = cs2.skill_id
          WHERE LOWER(s2.name) = ANY($${idx++})
        )`);
        params.push(context.skills.map(s => s.toLowerCase()));
      }

      if (context.minExperience != null) {
        conditions.push(`c.total_experience >= $${idx++}`);
        params.push(context.minExperience);
      }

      if (context.location) {
        conditions.push(`LOWER(c.location) LIKE $${idx++}`);
        params.push(`%${context.location.toLowerCase()}%`);
      }

      const where = conditions.join(' AND ');

      // Combined query: vector similarity + structured filters in ONE query
      const sql = `
        WITH semantic_matches AS (
          SELECT
            (metadata->>'candidateId')::UUID AS candidate_id,
            metadata->>'candidateName' AS candidate_name,
            MAX(1 - (embedding <=> '${vectorStr}'::vector)) AS similarity
          FROM ${INDEX_NAME}
          WHERE 1=1
          ${context.positionId ? `AND metadata->>'positionId' = $${idx++}` : ''}
          GROUP BY metadata->>'candidateId', metadata->>'candidateName'
          HAVING MAX(1 - (embedding <=> '${vectorStr}'::vector)) > 0.3
          ORDER BY similarity DESC
          LIMIT 20
        )
        SELECT DISTINCT ON (c.id)
          c.id, c.full_name, c.email, c.current_title, c.location,
          c.total_experience, c.experience_level,
          cp.match_score, cp.ai_summary, cp.resume_url,
          sm.similarity AS semantic_score,
          COALESCE(
            (SELECT jsonb_agg(jsonb_build_object('name', s.name, 'years', cs.years))
             FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
             WHERE cs.candidate_id = c.id), '[]'::jsonb
          ) AS skills
        FROM semantic_matches sm
        JOIN candidates c ON c.id = sm.candidate_id
        INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
        LEFT JOIN positions p ON p.id = cp.position_id
        WHERE ${where}
        ORDER BY c.id, sm.similarity DESC
      `;

      if (context.positionId) {
        params.push(context.positionId);
      }

      const rows = await query(sql, params);

      // Sort by combined score
      const results = rows
        .map((r: any) => ({
          name: r.full_name, email: r.email, title: r.current_title,
          location: r.location, experience: r.total_experience,
          matchScore: r.match_score, semanticScore: Math.round(r.semantic_score * 100) / 100,
          summary: r.ai_summary, resumeUrl: r.resume_url, skills: r.skills,
        }))
        .sort((a: any, b: any) => (b.semanticScore || 0) - (a.semanticScore || 0))
        .slice(0, context.limit || 10);

      return { count: results.length, candidates: results };
    } catch (err: any) {
      console.error('[hybrid-search] Error:', err.message);
      return { error: err.message, count: 0, candidates: [] };
    }
  },
});
