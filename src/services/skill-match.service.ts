import { pool, query } from '../config/database';
import { buildSkillMatchPrompt } from '../mastra/prompts/jd-extraction.prompt';
import {
  skillMatcherAgent,
  skillMatchSchema,
  SkillMatchResult,
} from '../mastra/agents/jd-parser.agent';

export async function matchAndSaveSkills(
  candidateId: string,
  candidatePositionId: string,
  positionId: string
): Promise<SkillMatchResult | null> {
  // Get position skills
  const positionSkills = await query(
    `SELECT ps.id, s.name, ps.is_required
     FROM position_skills ps JOIN skills s ON s.id = ps.skill_id
     WHERE ps.position_id = $1`,
    [positionId]
  );

  if (positionSkills.length === 0) return null;

  // Get candidate skills
  const candidateSkills = await query(
    `SELECT cs.id, s.name, cs.years
     FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
     WHERE cs.candidate_id = $1`,
    [candidateId]
  );

  // AI compares them
  const prompt = buildSkillMatchPrompt(
    positionSkills.map((s: any) => ({ name: s.name, isRequired: s.is_required })),
    candidateSkills.map((s: any) => ({ name: s.name, years: s.years }))
  );

  const result = await skillMatcherAgent.generate(prompt, {
    structuredOutput: { schema: skillMatchSchema as any },
  });
  const matchResult = result.object as unknown as SkillMatchResult;

  // Save to DB
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Clear existing matches
    await client.query(
      'DELETE FROM candidate_skill_matches WHERE candidate_position_id = $1',
      [candidatePositionId]
    );

    // Save matched/missing/partial skills
    for (const match of matchResult.matches) {
      // Find position_skill_id
      const ps = positionSkills.find(
        (s: any) => s.name.toLowerCase() === match.jdSkill.toLowerCase()
      );
      // Find candidate_skill_id
      const cs = match.resumeSkill
        ? candidateSkills.find(
            (s: any) => s.name.toLowerCase() === match.resumeSkill!.toLowerCase()
          )
        : null;

      await client.query(
        `INSERT INTO candidate_skill_matches
           (candidate_position_id, position_skill_id, candidate_skill_id, status, jd_term, resume_term, match_notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          candidatePositionId,
          ps?.id || null,
          cs?.id || null,
          match.status,
          match.jdSkill,
          match.resumeSkill,
          match.matchNotes,
        ]
      );
    }

    // Save extra skills
    for (const extra of matchResult.extraSkills) {
      const cs = candidateSkills.find(
        (s: any) => s.name.toLowerCase() === extra.resumeSkill.toLowerCase()
      );

      await client.query(
        `INSERT INTO candidate_skill_matches
           (candidate_position_id, position_skill_id, candidate_skill_id, status, jd_term, resume_term, match_notes)
         VALUES ($1, NULL, $2, 'extra', NULL, $3, $4)`,
        [candidatePositionId, cs?.id || null, extra.resumeSkill, extra.matchNotes]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return matchResult;
}
