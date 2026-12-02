import "server-only";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readBody, safeFetch } from "@/lib/extract/safe-fetch";
import { addPinsToCategories } from "./categories-server";
import {
  IMAGE_EXT,
  UPLOAD_PATH_RE,
  normaliseTag,
  type SaveArtist,
  type SaveImage,
  type SavePinsRequest,
  type SavePinsResponse,
} from "./types";

const BUCKET = "pins";
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const THUMB_WIDTH = 640;
const CACHE_FOREVER = "31536000"; // files never change: new image = new path

type Supa = SupabaseClient;

function clean<T extends Record<string, unknown>>(obj: T) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;
}

/** Finds the artist (by stable user id, then by handle) or creates them. Refreshes handle/name/avatar. */
async function upsertArtist(supabase: Supa, a: SaveArtist | null | undefined): Promise<string | null> {
  if (!a || !(a.platformUserId || a.handle || a.displayName)) return null;

  let id: string | undefined;
  if (a.platformUserId) {
    const { data } = await supabase
      .from("artists").select("id")
      .eq("platform", a.platform).eq("platform_user_id", a.platformUserId)
      .maybeSingle();
    id = data?.id;
  }
  if (!id && a.handle) {
    // Escape LIKE wildcards: handles often contain "_".
    const pattern = a.handle.replace(/[\\%_]/g, "\\$&");
    const { data } = await supabase
      .from("artists").select("id")
      .eq("platform", a.platform).ilike("handle", pattern)
      .limit(1).maybeSingle();
    id = data?.id;
  }

  const fields = clean({
    platform: a.platform,
    platform_user_id: a.platformUserId,
    handle: a.handle,
    display_name: a.displayName,
    profile_url: a.profileUrl,
    avatar_url: a.avatarUrl,
  });

  if (id) {
    const { error } = await supabase.from("artists").update(fields).eq("id", id);
    if (error) throw new Error(`Couldn't update artist: ${error.message}`);
    return id;
  }
  const { data, error } = await supabase.from("artists").insert(fields).select("id").single();
  if (error) throw new Error(`Couldn't create artist: ${error.message}`);
  return data.id;
}

/** Gets the image bytes, from the web or from a file the browser already uploaded. */
async function loadImage(supabase: Supa, img: SaveImage) {
  if (img.uploadedPath) {
    if (!UPLOAD_PATH_RE.test(img.uploadedPath)) throw new Error("Invalid upload path");
    const { data, error } = await supabase.storage.from(BUCKET).download(img.uploadedPath);
    if (error || !data) throw new Error(`Couldn't read uploaded file: ${error?.message ?? "missing"}`);
    const ext = img.uploadedPath.split(".").pop()!;
    const contentType = Object.keys(IMAGE_EXT).find((k) => IMAGE_EXT[k] === ext) ?? data.type;
    return {
      buffer: Buffer.from(await data.arrayBuffer()),
      contentType,
      originalPath: img.uploadedPath,
      alreadyStored: true,
    };
  }

  if (!img.remoteUrl) throw new Error("Image has no URL or file");
  const { res } = await safeFetch(img.remoteUrl, { accept: "image/*", timeoutMs: 20_000 });
  const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim();
  const ext = IMAGE_EXT[contentType];
  if (!ext) throw new Error(`Not a supported image (${contentType || "unknown type"})`);
  const buffer = await readBody(res, MAX_IMAGE_BYTES);
  return {
    buffer,
    contentType,
    originalPath: `originals/${crypto.randomUUID()}.${ext}`,
    alreadyStored: false,
  };
}

async function upload(supabase: Supa, path: string, body: Buffer, contentType: string) {
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, body, { contentType, cacheControl: CACHE_FOREVER, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
}

async function saveTags(supabase: Supa, pinIds: string[], tags: SavePinsRequest["tags"]) {
  const byName = new Map<string, SavePinsRequest["tags"][number]["origin"]>();
  for (const t of tags) {
    const name = normaliseTag(t.name);
    if (name && !byName.has(name)) byName.set(name, t.origin);
  }
  if (!byName.size || !pinIds.length) return;

  const { data: rows, error } = await supabase
    .from("tags")
    .upsert([...byName.keys()].map((name) => ({ name })), { onConflict: "name" })
    .select("id, name");
  if (error) throw new Error(`Couldn't save tags: ${error.message}`);

  const links = pinIds.flatMap((pin_id) =>
    rows.map((r) => ({ pin_id, tag_id: r.id, origin: byName.get(r.name) ?? "manual" })),
  );
  const { error: linkError } = await supabase
    .from("pin_tags")
    .upsert(links, { onConflict: "pin_id,tag_id", ignoreDuplicates: true });
  if (linkError) throw new Error(`Couldn't tag pins: ${linkError.message}`);
}

/**
 * Saves one or more images from the same source as pins:
 * artist -> for each image: copy original + make thumbnail -> pin row -> tags.
 * Runs with the signed-in user's session, so RLS enforces owner-only writes.
 */
export async function savePins(supabase: Supa, req: SavePinsRequest): Promise<SavePinsResponse> {
  const result: SavePinsResponse = { saved: [], skipped: [] };

  // Skip images of this post that are already on the board.
  const existing = new Set<number>();
  if (req.sourcePostId) {
    const { data } = await supabase
      .from("pins").select("image_index")
      .eq("source_platform", req.sourcePlatform).eq("source_post_id", req.sourcePostId);
    data?.forEach((p) => existing.add(p.image_index));
  }

  const artistId = await upsertArtist(supabase, req.artist);

  for (const img of req.images) {
    if (req.sourcePostId && existing.has(img.index)) {
      result.skipped.push({ index: img.index, reason: "Already saved" });
      continue;
    }

    const written: string[] = [];
    try {
      const { buffer, contentType, originalPath, alreadyStored } = await loadImage(supabase, img);
      if (alreadyStored) written.push(originalPath);

      const meta = await sharp(buffer).metadata();
      const rotated = (meta.orientation ?? 1) >= 5; // EXIF says the image is turned 90°
      const width = rotated ? meta.height : meta.width;
      const height = rotated ? meta.width : meta.height;

      const thumb = await sharp(buffer)
        .rotate()
        .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      const thumbPath = originalPath.replace(/^originals\//, "thumbs/").replace(/\.\w+$/, ".webp");

      if (!alreadyStored) {
        await upload(supabase, originalPath, buffer, contentType);
        written.push(originalPath);
      }
      await upload(supabase, thumbPath, thumb, "image/webp");
      written.push(thumbPath);

      const { data, error } = await supabase
        .from("pins")
        .insert(clean({
          artist_id: artistId ?? undefined,
          source_url: req.sourceUrl,
          source_platform: req.sourcePlatform,
          source_post_id: req.sourcePostId,
          image_index: img.index,
          original_image_url: img.remoteUrl,
          storage_path: originalPath,
          thumb_path: thumbPath,
          width,
          height,
          title: req.title,
          post_text: req.postText,
          notes: req.notes,
          posted_at: req.postedAt,
          hidden: req.hidden ? true : undefined,
        }))
        .select("id")
        .single();
      if (error) {
        throw new Error(error.code === "23505" ? "Already saved" : `Couldn't save pin: ${error.message}`);
      }
      result.saved.push({ id: data.id, index: img.index });
    } catch (err) {
      // Don't leave orphaned files behind when a pin fails.
      if (written.length) await supabase.storage.from(BUCKET).remove(written);
      result.skipped.push({ index: img.index, reason: err instanceof Error ? err.message : "Failed" });
    }
  }

  const savedIds = result.saved.map((s) => s.id);
  await saveTags(supabase, savedIds, req.tags);
  try {
    await addPinsToCategories(supabase, savedIds, req.categories ?? []);
  } catch (err) {
    result.warning = err instanceof Error ? err.message : "Couldn't add to categories";
  }
  return result;
}
