import { PgVector } from '@mastra/pg';
import { env } from './env';

export const INDEX_NAME = 'resume_embeddings';
export const EMBEDDING_DIMENSION = 1536; // text-embedding-3-small

export const pgVector = new PgVector({
  connectionString: env.databaseUrl,
});

export async function ensureVectorIndex(): Promise<void> {
  try {
    await pgVector.createIndex({
      indexName: INDEX_NAME,
      dimension: EMBEDDING_DIMENSION,
      metric: 'cosine',
    });
    console.log('Vector index ready');
  } catch (err: any) {
    if (err.message?.includes('already exists')) {
      console.log('Vector index already exists');
    } else {
      console.error('Vector index error:', err.message);
    }
  }
}
