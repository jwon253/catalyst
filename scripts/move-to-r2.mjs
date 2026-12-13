// Copies every image from Supabase Storage to a folder on this computer (a
// backup), then from there to Cloudflare R2. Also saves the database tables as
// JSON. Never deletes anything, and is safe to re-run: finished files are skipped.
//
//   node scripts/move-to-r2.mjs --limit 20   try 20 files
//   node scripts/move-to-r2.mjs              everything
//   node scripts/move-to-r2.mjs --check      only compare the three places
//
// Reads keys from .env.local. Backup folder: ../catalyst-backup
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BACKUP = resolve(ROOT, "..", "catalyst-backup");
const SOURCE_BUCKET = "pins";
const PARALLEL = 6;
const TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" };

const env = {};
for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
  const i = line.indexOf("=");
  if (i > 0 && !line.trim().startsWith("#")) env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
}
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) {
  if (!env[k]) throw new Error(`${k} is missing from .env.local`);
}

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : Infinity;
if (!(limit > 0)) throw new Error("--limit needs a number, e.g. --limit 20");

const SUPABASE_URL = new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin;
const supabase = createClient(SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: "WHEN_REQUIRED", // uploads send ContentMD5 instead
});

// Supabase's S3 connection. Its normal download addresses are always served from
// the CDN cache (even with ?cacheNonce=), which uses up the cached egress quota.
let source;
const cacheStatus = new Map(); // request path -> cf-cache-status
function supabaseS3() {
  if (source) return source;
  for (const k of ["SUPABASE_S3_ACCESS_KEY_ID", "SUPABASE_S3_SECRET_ACCESS_KEY", "SUPABASE_S3_REGION"]) {
    if (!env[k]) {
      stop = `${k} is missing from .env.local, so files can't be downloaded.`;
      throw new Error(stop);
    }
  }
  source = new S3Client({
    region: env.SUPABASE_S3_REGION,
    endpoint: `${SUPABASE_URL.replace(".supabase.co", ".storage.supabase.co")}/storage/v1/s3`,
    forcePathStyle: true,
    credentials: { accessKeyId: env.SUPABASE_S3_ACCESS_KEY_ID, secretAccessKey: env.SUPABASE_S3_SECRET_ACCESS_KEY },
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  // Keep each response's cache header, so a cached download can be spotted.
  const handler = source.config.requestHandler;
  const handle = handler.handle.bind(handler);
  handler.handle = async (request, options) => {
    const result = await handle(request, options);
    cacheStatus.set(decodeURIComponent(request.path), result.response.headers["cf-cache-status"]);
    return result;
  };
  return source;
}

let stop = null; // set to a reason to end the run early

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const md5 = (buf) => createHash("md5").update(buf).digest();

/** Every file in the Supabase bucket: { path, size, type, etag }. */
async function listSupabase(folder = "") {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage
      .from(SOURCE_BUCKET)
      .list(folder, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`Couldn't list Supabase files: ${error.message}`);
    for (const f of data) {
      const path = folder ? `${folder}/${f.name}` : f.name;
      if (f.id === null) files.push(...(await listSupabase(path)));
      else if (f.metadata) files.push({ path, size: f.metadata.size, type: f.metadata.mimetype, etag: (f.metadata.eTag ?? "").replace(/"/g, "") });
    }
    if (data.length < 1000) return files;
  }
}

/** Every file in R2: path -> { size, etag }. */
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

const localPath = (file) => join(BACKUP, "images", ...file.path.split("/"));
const hasLocal = async (file) => (await stat(localPath(file)).catch(() => null))?.size === file.size;

const seen = { downloaded: 0, bytes: 0, uploaded: 0, cache: {} };

async function download(file) {
  const res = await supabaseS3().send(new GetObjectCommand({ Bucket: SOURCE_BUCKET, Key: file.path }), {
    abortSignal: AbortSignal.timeout(120_000),
  });
  const requestPath = `/storage/v1/s3/${SOURCE_BUCKET}/${file.path}`;
  const cache = cacheStatus.get(requestPath) ?? "unknown";
  cacheStatus.delete(requestPath);
  const body = Buffer.from(await res.Body.transformToByteArray());
  seen.cache[cache] = (seen.cache[cache] ?? 0) + 1;
  seen.downloaded++;
  seen.bytes += body.length;
  if (!["DYNAMIC", "MISS", "BYPASS"].includes(cache)) stop = `Couldn't confirm a file skipped Supabase's cache (${cache}).`;
  if (body.length !== file.size) throw new Error(`size is ${body.length}, expected ${file.size}`);
  if (/^[0-9a-f]{32}$/.test(file.etag) && md5(body).toString("hex") !== file.etag) throw new Error("contents don't match Supabase's checksum");
  const dest = localPath(file);
  await mkdir(dirname(dest), { recursive: true });
  // Write then rename, so an interrupted run never leaves a half-written file.
  await writeFile(`${dest}.part`, body);
  await rename(`${dest}.part`, dest);
}

async function copy(file, inR2) {
  if (!(await hasLocal(file))) await download(file);
  const body = await readFile(localPath(file));
  const sum = md5(body);
  if (inR2.get(file.path)?.etag === sum.toString("hex")) return;
  // R2 rejects the upload if what it receives doesn't match ContentMD5.
  await r2.send(
    new PutObjectCommand({
      Bucket: env.R2_BUCKET,
      Key: file.path,
      Body: body,
      ContentMD5: sum.toString("base64"),
      ContentType: file.type || TYPES[file.path.split(".").pop()?.toLowerCase()] || "application/octet-stream",
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
  seen.uploaded++;
}

async function backupTables() {
  // Columns that identify a row, so paging is stable.
  const tables = { artists: ["id"], pins: ["id"], tags: ["id"], boards: ["id"], pin_tags: ["pin_id", "tag_id"], board_pins: ["board_id", "pin_id"] };
  const dir = join(BACKUP, "database", new Date().toISOString().slice(0, 10));
  await mkdir(dir, { recursive: true });
  for (const [table, keys] of Object.entries(tables)) {
    const rows = [];
    for (;;) {
      let q = supabase.from(table).select("*");
      for (const k of keys) q = q.order(k);
      const { data, error } = await q.range(rows.length, rows.length + 999);
      if (error) {
        console.log(`  ! ${table}: not backed up (${error.message})`);
        process.exitCode = 1;
        break;
      }
      rows.push(...data);
      if (data.length < 1000) {
        await writeFile(join(dir, `${table}.json`), JSON.stringify(rows, null, 1));
        console.log(`  ${table}: ${rows.length} rows`);
        break;
      }
    }
  }
}

const files = await listSupabase();
let inR2 = await listR2();
const total = files.reduce((a, f) => a + f.size, 0);
console.log(`Supabase: ${files.length} files, ${mb(total)}. R2: ${inR2.size} files.`);

if (!checkOnly) {
  console.log("Database backup:");
  await backupTables();

  const queue = files.filter((f) => inR2.get(f.path)?.size !== f.size || !existsSync(localPath(f))).slice(0, limit);
  console.log(`Copying ${queue.length} files (${mb(queue.reduce((a, f) => a + f.size, 0))})...`);
  const failed = [];
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (next < queue.length && !stop) {
        const file = queue[next++];
        for (let attempt = 1; ; attempt++) {
          try {
            await copy(file, inR2);
            break;
          } catch (err) {
            if (attempt === 3 || stop) {
              failed.push(`${file.path}: ${err.message}`);
              break;
            }
            await new Promise((r) => setTimeout(r, attempt * 2000));
          }
        }
        if (++done % 200 === 0) console.log(`  ${done} / ${queue.length}`);
      }
    }),
  );
  console.log(`Downloaded ${seen.downloaded} (${mb(seen.bytes)}), uploaded ${seen.uploaded}. Supabase cache:`, seen.cache);
  if (stop) console.log(`STOPPED EARLY: ${stop}`);
  if (failed.length) console.log(`${failed.length} failed:\n  ${failed.slice(0, 10).join("\n  ")}\nRun the script again to retry.`);
  if (stop || failed.length) process.exitCode = 1;
  inR2 = await listR2();
}

let local = 0;
let remote = 0;
for (const f of files) {
  if (await hasLocal(f)) local++;
  if (inR2.get(f.path)?.size === f.size) remote++;
}
console.log(`Check: ${local} / ${files.length} on this computer, ${remote} / ${files.length} in R2.`);
