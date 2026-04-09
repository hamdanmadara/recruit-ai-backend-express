import { pool, query } from '../config/database';
import { buildJdExtractionPrompt } from '../mastra/prompts/jd-extraction.prompt';
import {
  jdExtractorAgent,
  jdSkillsSchema,
  JdSkills,
} from '../mastra/agents/jd-parser.agent';

export async function extractAndSavePositionSkills(
  positionId: string,
  jobDescription: string
): Promise<void> {
  // Extract skills from JD using AI
  const prompt = buildJdExtractionPrompt(jobDescription);
  const result = await jdExtractorAgent.generate(prompt, {
    structuredOutput: { schema: jdSkillsSchema as any },
  });
  const extracted = result.object as unknown as JdSkills;

  if (!extracted.skills || extracted.skills.length === 0) return;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Clear existing position skills
    await client.query('DELETE FROM position_skills WHERE position_id = $1', [positionId]);

    for (const skill of extracted.skills) {
      // Ensure skill exists in master table
      const skillRes = await client.query(
        `INSERT INTO skills (name, category) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET category = COALESCE(EXCLUDED.category, skills.category)
         RETURNING id`,
        [skill.name, skill.category]
      );
      const skillId = skillRes.rows[0].id;

      // Link to position
      await client.query(
        `INSERT INTO position_skills (position_id, skill_id, is_required, min_years)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (position_id, skill_id) DO UPDATE SET is_required = $3, min_years = $4`,
        [positionId, skillId, skill.isRequired, skill.minYears]
      );
    }

    await client.query('COMMIT');
    console.log(`Extracted ${extracted.skills.length} skills from JD for position ${positionId}`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
