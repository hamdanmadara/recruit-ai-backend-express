/**
 * Generate embeddings for all existing resumes that don't have them yet.
 * Run: npx tsx src/scripts/generate-embeddings.ts
 */

import '../config/env';
import { query } from '../config/database';
import { ensureVectorIndex } from '../config/vector';
import { generateAndStoreEmbeddings } from '../services/embedding.service';

async function main() {
  console.log('Ensuring vector index exists...');
  await ensureVectorIndex();

  // Get all candidate_positions with raw_text
  const rows = await query(`
    SELECT cp.candidate_id, cp.position_id, cp.raw_text, cp.ai_summary, c.full_name
    FROM candidate_positions cp
    JOIN candidates c ON c.id = cp.candidate_id
    WHERE cp.raw_text IS NOT NULL AND cp.raw_text != ''
  `);

  console.log(`Found ${rows.length} resumes to process.\n`);

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as any;
    console.log(`[${i + 1}/${rows.length}] Generating embeddings for: ${row.full_name}`);

    try {
      await generateAndStoreEmbeddings(
        row.candidate_id,
        row.position_id,
        row.raw_text,
        row.full_name,
        row.ai_summary
      );
      console.log(`  ✓ Done`);
    } catch (err: any) {
      console.error(`  ✗ Failed: ${err.message}`);
    }
  }

  console.log('\nAll done!');
  process.exit(0);
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
