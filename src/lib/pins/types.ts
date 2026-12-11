// Shared between the Add page (browser) and POST /api/pins (server).

export type TagOrigin = "manual" | "source" | "ai";

export type SaveImage = {
  /** Image on the web (e.g. pbs.twimg.com ... name=orig): the server downloads it. */
  remoteUrl?: string;
  /** File the browser already uploaded to Storage at originals/<uuid>.<ext>. */
  uploadedPath?: string;
  /** Position within the source post (0-based). */
  index: number;
};

export type SaveArtist = {
  platform: string;
  platformUserId?: string;
  handle?: string;
  displayName?: string;
  profileUrl?: string;
  avatarUrl?: string;
};

export type SavePinsRequest = {
  images: SaveImage[];
  artist?: SaveArtist | null;
  sourceUrl?: string;
  sourcePlatform: string;
  sourcePostId?: string;
  title?: string;
  postText?: string;
  notes?: string;
  postedAt?: string;
  tags: { name: string; origin: TagOrigin }[];
  /** Category slugs from src/lib/categories.ts, e.g. ["studies", "colour"]. */
  categories?: string[];
  hidden?: boolean;
};

export type SavePinsResponse = {
  saved: { id: string; index: number }[];
  skipped: { index: number; reason: string }[];
  /** Pins were saved, but something secondary (e.g. categories) failed. */
  warning?: string;
};

export const UPLOAD_PATH_RE = /^originals\/[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/;

export const IMAGE_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

/** Lowercase, trimmed, de-duplicated tag names. */
export function normaliseTag(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
}
