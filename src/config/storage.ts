import { createClient } from '@supabase/supabase-js';
import { env } from './env';

export const supabase = createClient(env.supabase.url, env.supabase.serviceRoleKey);

const BUCKET_NAME = 'resumes';

export async function ensureBucketExists(): Promise<void> {
  const { data: buckets } = await supabase.storage.listBuckets();

  const exists = buckets?.some((b) => b.name === BUCKET_NAME);
  if (exists) return;

  const { error } = await supabase.storage.createBucket(BUCKET_NAME, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024, // 10MB
    allowedMimeTypes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
    ],
  });

  if (error) throw new Error(`Failed to create storage bucket: ${error.message}`);
  console.log(`Storage bucket "${BUCKET_NAME}" created`);
}

export async function uploadFile(
  filePath: string,
  fileBuffer: Buffer,
  contentType: string
): Promise<string> {
  const { error } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(filePath, fileBuffer, { contentType, upsert: false });

  if (error) throw new Error(`File upload failed: ${error.message}`);

  const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(filePath);
  return data.publicUrl;
}
