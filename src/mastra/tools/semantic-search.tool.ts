import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { generateEmbedding } from '../../utils/embeddings';
import { pgVector, INDEX_NAME } from '../../config/vector';

export const semanticSearchTool = createTool({
  id: 'semantic-search',
  description: `Search resumes by meaning using AI embeddings.

USE WHEN: query is PURELY about subjective personal qualities or traits that no database field can capture. Examples:
- "Who seems like a good team lead?"
- "Find someone with startup mindset"
- "Who is a strong communicator?"
- "Someone with entrepreneurial spirit"

DO NOT USE FOR job roles, skills, or domains like "QA", "testing", "DevOps", "frontend" — use searchCandidates with roleKeyword instead.
DO NOT USE when query has exact filters → use searchCandidates
DO NOT USE when query needs meaning + filters → use hybridSearch
DO NOT USE when asking about one person → use getCandidateDetail

RETURNS: candidates ranked by semantic similarity to the query.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    query: z.string().describe('The natural language search query'),
    positionId: z.string().optional().describe('Filter to specific position'),
    topK: z.number().optional().describe('Number of results. Default: 10'),
  }),
  execute: async ({ context }) => {
    console.log('[semantic-search] Query:', context.query);

    try {
      const queryVector = await generateEmbedding(context.query);

      const filter: Record<string, any> = {};
      if (context.positionId) filter.positionId = context.positionId;

      const results = await pgVector.query({
        indexName: INDEX_NAME,
        queryVector,
        topK: context.topK || 10,
        filter: Object.keys(filter).length > 0 ? filter : undefined,
        minScore: 0.5,
      });

      if (!results || results.length === 0) {
        return { count: 0, results: [], message: 'No matching results found.' };
      }

      // Group by candidate, pick best match per candidate
      const candidateMap = new Map<string, any>();
      for (const r of results) {
        const meta = r.metadata as any;
        const candidateId = meta?.candidateId;
        if (!candidateId) continue;

        if (!candidateMap.has(candidateId) || r.score > candidateMap.get(candidateId).score) {
          candidateMap.set(candidateId, {
            candidateId, candidateName: meta.candidateName,
            positionId: meta.positionId,
            score: Math.round(r.score * 100) / 100,
            matchedText: meta.text?.substring(0, 200),
            type: meta.type,
          });
        }
      }

      const grouped = Array.from(candidateMap.values()).sort((a, b) => b.score - a.score);

      return { count: grouped.length, results: grouped };
    } catch (err: any) {
      console.error('[semantic-search] Error:', err.message);
      return { error: err.message, count: 0, results: [] };
    }
  },
});
