import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { secureQuery } from '../../utils/secureQuery';

export const sqlFallbackTool = createTool({
  id: 'sql-fallback',
  description: `LAST RESORT: Execute a read-only SQL query for questions that NO other tool can answer. This tool is secured with row-level security, read-only transactions, and query validation.

USE WHEN: ALL other tools cannot answer the question. Examples of questions only this tool can handle:
- "Who switched companies in the last year?"
- "Which candidate has the most certifications?"
- "Average experience by skill"
- "Who has worked at more than 2 companies?"
- "Candidates who graduated after 2020"
- Any complex analytical question that pre-built tools don't cover

DO NOT USE AS FIRST CHOICE. Always try searchCandidates, getCandidateDetail, compareCandidates, getStats, getSkillGap, searchByCompany, hybridSearch, or semanticSearch FIRST.

DATABASE SCHEMA (for writing SQL):
- candidates(id, full_name, email, phone, location, current_title, total_experience, experience_level)
- candidate_positions(candidate_id, position_id, user_id, match_score, ai_summary, strengths, gaps, status, resume_url, raw_text)
- skills(id, name, category)
- candidate_skills(candidate_id, skill_id, years)
- candidate_education(candidate_id, degree, field, institution, start_year, end_year)
- candidate_experience(candidate_id, title, company, employment_type, start_date, end_date, description, is_current)
- candidate_certifications(candidate_id, name, issuer, year)
- candidate_projects(candidate_id, name, description, technologies)
- positions(id, user_id, title, description, department, location, status)
- position_skills(position_id, skill_id, is_required, min_years)
- candidate_skill_matches(candidate_position_id, status, jd_term, resume_term, match_notes)
- candidate_assessments(candidate_position_id, label, status)

RULES: Only SELECT. Row-level security enforces user data isolation automatically. Max 50 rows returned.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED for RLS'),
    sql: z.string().describe('The SELECT query to execute'),
    explanation: z.string().describe('What this query does and why'),
  }),
  execute: async ({ context }) => {
    console.log('[sql-fallback]', context.explanation);
    console.log('[sql-fallback] SQL:', context.sql);

    try {
      const rows = await secureQuery(context.userId, context.sql);
      return {
        rowCount: rows.length,
        rows: rows.slice(0, 50),
        truncated: rows.length > 50,
      };
    } catch (err: any) {
      console.error('[sql-fallback] Error:', err.message);
      return { error: `Query failed: ${err.message}. Try rephrasing or use a different tool.` };
    }
  },
});
