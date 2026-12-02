import { isOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { savePins } from "@/lib/pins/save";
import { cleanCategories } from "@/lib/pins/categories-server";
import type { SavePinsRequest, TagOrigin } from "@/lib/pins/types";

export const maxDuration = 60; // downloading + resizing up to 4 images

const str = (v: unknown, max = 2000) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;

const httpUrl = (v: unknown) => {
  const s = str(v);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : undefined;
  } catch {
    return undefined;
  }
};

const ORIGINS: TagOrigin[] = ["manual", "source", "ai"];

/* eslint-disable @typescript-eslint/no-explicit-any -- validating untyped JSON */
function parse(body: any): SavePinsRequest | string {
  if (!Array.isArray(body?.images) || body.images.length === 0) return "Pick at least one image";
  if (body.images.length > 10) return "Too many images at once (max 10)";

  const images = body.images.map((img: any, i: number) => ({
    remoteUrl: httpUrl(img?.remoteUrl),
    uploadedPath: str(img?.uploadedPath, 200),
    index: Number.isInteger(img?.index) && img.index >= 0 && img.index < 100 ? img.index : i,
  }));
  if (images.some((i: any) => !i.remoteUrl && !i.uploadedPath)) return "Each image needs a URL or uploaded file";

  const a = body.artist;
  const artist = a
    ? {
        platform: str(a.platform, 30) ?? "other",
        platformUserId: str(a.platformUserId, 100),
        handle: str(a.handle, 100)?.replace(/^@/, ""),
        displayName: str(a.displayName, 200),
        profileUrl: httpUrl(a.profileUrl),
        avatarUrl: httpUrl(a.avatarUrl),
      }
    : null;

  const postedAt = str(body.postedAt, 50);

  return {
    images,
    artist,
    sourceUrl: httpUrl(body.sourceUrl),
    sourcePlatform: str(body.sourcePlatform, 30) ?? "upload",
    sourcePostId: str(body.sourcePostId, 100),
    title: str(body.title, 300),
    postText: str(body.postText, 5000),
    notes: str(body.notes, 5000),
    postedAt: postedAt && !Number.isNaN(Date.parse(postedAt)) ? new Date(postedAt).toISOString() : undefined,
    tags: (Array.isArray(body.tags) ? body.tags : [])
      .slice(0, 50)
      .map((t: any) => ({
        name: str(t?.name, 40) ?? "",
        origin: ORIGINS.includes(t?.origin) ? t.origin : "manual",
      }))
      .filter((t: any) => t.name),
    categories: cleanCategories(body.categories),
    hidden: body.hidden === true,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** POST /api/pins: save images as pins. Owner only. */
export async function POST(request: Request) {
  if (!(await isOwner())) {
    return Response.json({ error: "Not authorised" }, { status: 401 });
  }

  let parsed: SavePinsRequest | string;
  try {
    parsed = parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (typeof parsed === "string") return Response.json({ error: parsed }, { status: 400 });

  try {
    const supabase = await createClient();
    return Response.json(await savePins(supabase, parsed));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Save failed" }, { status: 500 });
  }
}
