import { MDocument } from '@mastra/rag';
import { generateEmbeddings } from '../utils/embeddings';
import { pgVector, INDEX_NAME } from '../config/vector';

export async function generateAndStoreEmbeddings(
  candidateId: string,
  positionId: string,
  rawText: string,
  candidateName: string,
  aiSummary: string | null
): Promise<void> {
  // Create document from resume text and chunk it
  const doc = MDocument.fromText(rawText);
  const chunks = await doc.chunk({
    strategy: 'recursive',
    size: 512,
    overlap: 50,
  });

  if (chunks.length === 0) return;

  const chunkTexts = chunks.map((chunk: any) => chunk.text);

  // Add AI summary as an extra chunk if available
  if (aiSummary) {
    chunkTexts.push(aiSummary);
  }

  // Generate embeddings via OpenAI API directly
  const embeddings = await generateEmbeddings(chunkTexts);

  // Build metadata for each chunk
  const metadata = chunkTexts.map((text: string, i: number) => ({
    text,
    candidateId,
    positionId,
    candidateName,
    type: i < chunks.length ? 'resume_chunk' : 'ai_summary',
  }));

  // Store in pgvector
  await pgVector.upsert({
    indexName: INDEX_NAME,
    vectors: embeddings,
    metadata,
  });
}
