import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { query } from '../../config/database';

export const getSkillGapTool = createTool({
  id: 'get-skill-gap',
  description: `Get skill gap analysis for a candidate against a position.

USE WHEN: recruiter asks about skill matching or gaps. Examples:
- "What skills is Hamdan missing?"
- "Does Ravi meet the requirements?"
- "Skill gap analysis for this candidate"
- "Which required skills does Hamdan have?"

DO NOT USE WHEN:
- Recruiter wants to search candidates → use searchCandidates
- Recruiter wants full profile → use getCandidateDetail

RETURNS: matched skills, missing skills, partial matches, extra skills, and match rate.`,
  inputSchema: z.object({
    userId: z.string().describe('Recruiter user ID — REQUIRED'),
    candidateName: z.string().optional().describe('Candidate name (partial match)'),
    candidateId: z.string().optional().describe('Candidate ID'),
    positionId: z.string().optional().describe('Position ID to check against'),
  }),
  execute: async ({ context }) => {
    // Find candidate
    let candidateId = context.candidateId;
    if (!candidateId && context.candidateName) {
      const rows = await query(
        `SELECT c.id FROM candidates c
         INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
         WHERE cp.user_id = $1 AND LOWER(c.full_name) LIKE $2 LIMIT 1`,
        [context.userId, `%${context.candidateName.toLowerCase()}%`]
      );
      if (rows.length === 0) return { error: 'Candidate not found in your data.' };
      candidateId = (rows[0] as any).id;
    }
    if (!candidateId) return { error: 'Please provide a candidate name or ID.' };

    // Find candidate_position
    const cpQuery = context.positionId
      ? 'SELECT id, position_id FROM candidate_positions WHERE candidate_id = $1 AND position_id = $2'
      : 'SELECT id, position_id FROM candidate_positions WHERE candidate_id = $1 ORDER BY match_score DESC NULLS LAST LIMIT 1';
    const cpParams = context.positionId ? [candidateId, context.positionId] : [candidateId];
    const cpRows = await query(cpQuery, cpParams);

    if (cpRows.length === 0) return { error: 'No position data found for this candidate.' };
    const cp = cpRows[0] as any;

    // Get skill matches
    const matches = await query(
      `SELECT csm.status, csm.jd_term, csm.resume_term, csm.match_notes
       FROM candidate_skill_matches csm
       WHERE csm.candidate_position_id = $1
       ORDER BY csm.status`,
      [cp.id]
    );

    if (matches.length === 0) {
      // Fallback: compare directly from position_skills and candidate_skills
      const posSkills = await query(
        `SELECT s.name, ps.is_required, ps.min_years
         FROM position_skills ps JOIN skills s ON s.id = ps.skill_id
         WHERE ps.position_id = $1`,
        [cp.position_id]
      );

      const candSkills = await query(
        `SELECT s.name, cs.years
         FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
         WHERE cs.candidate_id = $1`,
        [candidateId]
      );

      const candSkillNames = new Set(candSkills.map((s: any) => s.name.toLowerCase()));
      const posSkillNames = new Set(posSkills.map((s: any) => s.name.toLowerCase()));

      const matched = posSkills.filter((s: any) => candSkillNames.has(s.name.toLowerCase()));
      const missing = posSkills.filter((s: any) => !candSkillNames.has(s.name.toLowerCase()));
      const extra = candSkills.filter((s: any) => !posSkillNames.has(s.name.toLowerCase()));

      return {
        matched: matched.map((s: any) => ({ skill: s.name, required: s.is_required })),
        missing: missing.map((s: any) => ({ skill: s.name, required: s.is_required })),
        extra: extra.map((s: any) => ({ skill: s.name, years: s.years })),
        matchRate: posSkills.length > 0
          ? `${matched.length}/${posSkills.length} required skills matched`
          : 'No position skills defined',
      };
    }

    // Group by status
    const grouped = {
      matched: matches.filter((m: any) => m.status === 'matched').map((m: any) => ({
        jdSkill: m.jd_term, resumeSkill: m.resume_term, notes: m.match_notes,
      })),
      missing: matches.filter((m: any) => m.status === 'missing').map((m: any) => ({
        jdSkill: m.jd_term, notes: m.match_notes,
      })),
      partial: matches.filter((m: any) => m.status === 'partial').map((m: any) => ({
        jdSkill: m.jd_term, resumeSkill: m.resume_term, notes: m.match_notes,
      })),
      extra: matches.filter((m: any) => m.status === 'extra').map((m: any) => ({
        resumeSkill: m.resume_term, notes: m.match_notes,
      })),
    };

    const totalRequired = grouped.matched.length + grouped.missing.length + grouped.partial.length;

    return {
      ...grouped,
      matchRate: `${grouped.matched.length}/${totalRequired} skills matched`,
    };
  },
});
