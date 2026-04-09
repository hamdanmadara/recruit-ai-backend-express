import { Agent } from '@mastra/core/agent';
import { z } from 'zod';
import { secureQuery } from '../utils/secureQuery';
import { QueryResult } from './query-executor.service';

const sqlSchema = z.object({
  sql: z.string().describe('The SELECT query to execute'),
  explanation: z.string().describe('What this query does'),
});

const sqlAgent = new Agent({
  name: 'SQL Generator',
  instructions: `You generate read-only PostgreSQL SELECT queries for a recruitment database.

DATABASE SCHEMA:
- candidates(id UUID, full_name, email, phone, location, current_title, total_experience DECIMAL, experience_level)
- candidate_positions(id UUID, candidate_id, position_id, user_id, match_score DECIMAL, ai_summary TEXT, strengths JSONB, gaps JSONB, status, resume_url, raw_text TEXT)
- skills(id SERIAL, name, category)
- candidate_skills(candidate_id, skill_id, years DECIMAL)
- candidate_education(candidate_id, degree, field, institution, start_year, end_year)
- candidate_experience(candidate_id, title, company, employment_type, start_date DATE, end_date DATE, description TEXT, is_current BOOLEAN)
- candidate_certifications(candidate_id, name, issuer, year)
- candidate_projects(candidate_id, name, description TEXT, technologies TEXT)
- positions(id UUID, user_id, title, description TEXT, department, location, status)
- position_skills(position_id, skill_id, is_required BOOLEAN, min_years)
- candidate_skill_matches(candidate_position_id, status VARCHAR, jd_term, resume_term, match_notes)
- candidate_assessments(candidate_position_id, label, status VARCHAR)

RULES:
- ONLY SELECT queries. Never INSERT/UPDATE/DELETE.
- Always filter by user_id for data isolation — it will be injected via RLS, but also add WHERE conditions.
- Use JOINs to combine tables. Use ILIKE for text matching.
- LIMIT results to 50 max.
- Return useful columns — names, titles, scores, not just IDs.
- Use DISTINCT to avoid duplicate rows.
- For counting, use COUNT(DISTINCT ...).`,
  model: 'openai/gpt-4o',
});

export async function generateSqlAndExecute(
  userMessage: string,
  userId: string,
  positionId: string | null
): Promise<QueryResult> {
  const positionContext = positionId ? `\nThe recruiter is viewing position_id = '${positionId}'. Filter by this.` : '';

  const prompt = `Generate a SQL query to answer this recruitment question:
"${userMessage}"

User ID for filtering: ${userId}${positionContext}

Generate the SELECT query.`;

  console.log('[sql-fallback] Generating SQL for:', userMessage);

  const result = await sqlAgent.generate(prompt, {
    structuredOutput: { schema: sqlSchema as any },
  });

  const sqlResult = result.object as unknown as { sql: string; explanation: string };
  console.log('[sql-fallback] SQL:', sqlResult.sql);
  console.log('[sql-fallback] Explanation:', sqlResult.explanation);

  const rows = await secureQuery(userId, sqlResult.sql);

  return {
    data: { rowCount: rows.length, rows: rows.slice(0, 50), query: sqlResult.explanation },
    source: 'sqlFallback',
    isEmpty: rows.length === 0,
  };
}
