import "server-only";
import { DeleteObjectsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_BASE_URL } from "@/lib/supabase/env";

// Where saved images live: Cloudflare R2 once NEXT_PUBLIC_IMAGE_BASE_URL is set
// (the address R2 serves them from), otherwise the Supabase "pins" bucket. One
// switch covers both saving and showing, so new images always land where the
// site looks for them.

const SUPABASE_BUCKET = "pins";
const ONE_YEAR = "31536000"; // files never change: new image = new path

export const usingR2 = IMAGE_BASE_URL !== null;

let cached: { client: S3Client; bucket: string } | undefined;

function r2() {
  if (cached) return cached;
  const read = (name: string) => {
    const value = process.env[name]?.trim();
    if (!value) throw new Error(`${name} isn't set, so images can't be saved to R2`);
    return value;
  };
  cached = {
    bucket: read("R2_BUCKET"),
    client: new S3Client({
      region: "auto",
      endpoint: `https://${read("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: read("R2_ACCESS_KEY_ID"), secretAccessKey: read("R2_SECRET_ACCESS_KEY") },
      requestChecksumCalculation: "WHEN_REQUIRED",
    }),
  };
  return cached;
}

export async function storeImage(supabase: SupabaseClient, path: string, body: Buffer, contentType: string) {
  if (usingR2) {
    const { client, bucket } = r2();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: path,
        Body: body,
        ContentType: contentType,
        CacheControl: `public, max-age=${ONE_YEAR}, immutable`,
      }),
    );
    return;
  }
  const { error } = await supabase.storage
    .from(SUPABASE_BUCKET)
    .upload(path, body, { contentType, cacheControl: ONE_YEAR, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
}

/** Cleans up after a failed save. Never throws: the original error matters more. */
export async function removeImages(supabase: SupabaseClient, paths: string[]) {
  if (!paths.length) return;
  try {
    if (usingR2) {
      const { client, bucket } = r2();
      await client.send(
        new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: paths.map((Key) => ({ Key })), Quiet: true } }),
      );
    } else {
      await supabase.storage.from(SUPABASE_BUCKET).remove(paths);
    }
  } catch (err) {
    console.error("Couldn't clean up images", paths, err);
  }
}

// Files picked from your computer go from the browser to Supabase first, which
// avoids Vercel's request size limit. With R2 on, that copy is only temporary.

export async function readBrowserUpload(supabase: SupabaseClient, path: string) {
  const { data, error } = await supabase.storage.from(SUPABASE_BUCKET).download(path);
  if (error || !data) throw new Error(`Couldn't read uploaded file: ${error?.message ?? "missing"}`);
  return data;
}

export async function removeBrowserUpload(supabase: SupabaseClient, path: string) {
  const { data, error } = await supabase.storage.from(SUPABASE_BUCKET).remove([path]);
  if (error) console.error("Couldn't remove temporary upload", path, error.message);
  // A delete that's blocked by permissions doesn't error, it just removes nothing.
  else if (!data?.length) console.error("Temporary upload wasn't removed (check storage policies)", path);
}
