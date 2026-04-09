import { env } from '../config/env';

const EMBEDDING_MODEL = 'text-embedding-3-small';
const MAX_BATCH_SIZE = 20;

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  // Batch if too many texts
  const allEmbeddings: number[][] = [];
  for (let i = 0; i < texts.length; i += MAX_BATCH_SIZE) {
    const batch = texts.slice(i, i + MAX_BATCH_SIZE);
    const batchResult = await callEmbeddingApi(batch);
    allEmbeddings.push(...batchResult);
  }
  return allEmbeddings;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  const results = await callEmbeddingApi([text]);
  if (!results.length) throw new Error('Failed to generate embedding');
  return results[0];
}

async function callEmbeddingApi(texts: string[]): Promise<number[][]> {
  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.openaiApiKey}`,
    },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: texts }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`OpenAI embedding failed (${response.status}): ${err}`);
  }

  const data = await response.json() as any;
  if (!data?.data?.length) throw new Error('Empty embedding response from OpenAI');

  return data.data
    .sort((a: any, b: any) => a.index - b.index)
    .map((item: any) => item.embedding);
}
