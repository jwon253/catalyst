// Deletes image files from Supabase Storage once they're safely in Cloudflare R2
// and in the backup folder. A file is only deleted when all three copies have the
// same size and the R2 and backup copies have the same contents (MD5). Anything
// else is left alone and listed. Run scripts/move-to-r2.mjs first.
//
//   node scripts/clear-supabase.mjs            dry run: only report
//   node scripts/clear-supabase.mjs --delete   actually delete
//
// The "pins" bucket itself is kept: uploads from the browser still pass through it.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BACKUP = resolve(ROOT, "..", "catalyst-backup");
const BUCKET = "pins";

const env = {};
for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
  const i = line.indexOf("=");
  if (i > 0 && !line.trim().startsWith("#")) env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
}
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) {
  if (!env[k]) throw new Error(`${k} is missing from .env.local`);
}
const doDelete = process.argv.includes("--delete");

const supabase = createClient(new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
});

async function listSupabase(folder = "") {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`Couldn't list Supabase files: ${error.message}`);
    for (const f of data) {
      const path = folder ? `${folder}/${f.name}` : f.name;
      if (f.id === null) files.push(...(await listSupabase(path)));
      else if (f.metadata) files.push({ path, size: f.metadata.size });
    }
    if (data.length < 1000) return files;
  }
}

async function listR2() {
  const files = new Map();
  let token;
  do {
    const page = await r2.send(new ListObjectsV2Command({ Bucket: env.R2_BUCKET, ContinuationToken: token }));
    for (const o of page.Contents ?? []) files.set(o.Key, { size: o.Size, etag: (o.ETag ?? "").replace(/"/g, "") });
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return files;
}

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const files = await listSupabase();
const inR2 = await listR2();
console.log(`Supabase: ${files.length} files, ${mb(files.reduce((a, f) => a + f.size, 0))}. R2: ${inR2.size} files.`);

const safe = [];
const kept = [];
for (const f of files) {
  const remote = inR2.get(f.path);
  const local = await readFile(join(BACKUP, "images", ...f.path.split("/"))).catch(() => null);
  let reason = null;
  if (!remote) reason = "not in R2";
  else if (remote.size !== f.size) reason = "R2 size differs";
  else if (!local) reason = "not in backup";
  else if (local.length !== f.size) reason = "backup size differs";
  else if (createHash("md5").update(local).digest("hex") !== remote.etag) reason = "backup and R2 contents differ";
  if (reason) kept.push(`${f.path}: ${reason}`);
  else safe.push(f);
}
console.log(`Safe to delete: ${safe.length} (${mb(safe.reduce((a, f) => a + f.size, 0))}). Keeping: ${kept.length}.`);
if (kept.length) console.log(`  ${kept.slice(0, 20).join("\n  ")}`);

if (!doDelete) {
  console.log("Dry run, nothing deleted. Add --delete to delete.");
} else {
  let deleted = 0;
  for (let i = 0; i < safe.length; i += 100) {
    const batch = safe.slice(i, i + 100).map((f) => f.path);
    const { data, error } = await supabase.storage.from(BUCKET).remove(batch);
    if (error) {
      console.log(`Stopped: ${error.message}`);
      process.exitCode = 1;
      break;
    }
    deleted += data.length;
  }
  const left = await listSupabase();
  console.log(`Deleted ${deleted}. Left in Supabase: ${left.length} files, ${mb(left.reduce((a, f) => a + f.size, 0))}.`);
}
