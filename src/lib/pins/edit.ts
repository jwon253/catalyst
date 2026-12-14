import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normaliseTag } from "./types";

/** Edits to a pin's text details. Empty strings clear a field. */
export type PinDetails = {
  title: string;
  postText: string;
  notes: string;
  sourceUrl: string;
  tags: string[];
  artist: {
    name: string;
    handle: string;
    url: string;
    /**
     * "all": correct this artist everywhere (every pin credited to them).
     * "this": credit only this pin to the artist typed in (an existing artist
     * with that handle, or a new one).
     */
    scope: "all" | "this";
  };
};

export type SavedDetails = {
  artistId: string | null;
  artistName: string | null;
  artistHandle: string | null;
  artistUrl: string | null;
  tags: string[];
};

const LIMITS = { title: 300, postText: 5000, notes: 5000, sourceUrl: 2000, name: 100, handle: 60, url: 2000 };
const HANDLE_RE = /^[\p{L}\p{N}_.-]+$/u;

const str = (v: unknown, max: number, field: string) => {
  if (typeof v !== "string") throw new Error(`${field} must be text`);
  const s = v.trim();
  if (s.length > max) throw new Error(`${field} is too long (max ${max} characters)`);
  return s;
};

const url = (v: unknown, field: string) => {
  const s = str(v, LIMITS.url, field);
  if (!s) return s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Error(`${field} isn't a valid link`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${field} must start with https://`);
  return u.toString();
};

/** Checks and tidies the details sent by the browser. Throws a readable message. */
export function parseDetails(raw: unknown): PinDetails {
  const d = (raw ?? {}) as Record<string, unknown>;
  const a = (d.artist ?? {}) as Record<string, unknown>;
  const handle = str(a.handle ?? "", LIMITS.handle, "Handle").replace(/^@+/, "");
  if (handle && !HANDLE_RE.test(handle)) throw new Error("Handle can only use letters, numbers, _ . and -");
  if (!Array.isArray(d.tags) || d.tags.length > 50) throw new Error("Tags must be a list (max 50)");
  if (a.scope !== "all" && a.scope !== "this") throw new Error("Unknown artist scope");
  return {
    title: str(d.title ?? "", LIMITS.title, "Title"),
    postText: str(d.postText ?? "", LIMITS.postText, "Description"),
    notes: str(d.notes ?? "", LIMITS.notes, "Notes"),
    sourceUrl: url(d.sourceUrl ?? "", "Original post link"),
    tags: [...new Set(d.tags.map((t) => normaliseTag(String(t))).filter(Boolean))],
    artist: {
      name: str(a.name ?? "", LIMITS.name, "Artist name"),
      handle,
      url: url(a.url ?? "", "Artist profile link"),
      scope: a.scope,
    },
  };
}

const orNull = (s: string) => s || null;

function platformOf(profileUrl: string) {
  try {
    const host = new URL(profileUrl).hostname.replace(/^www\./, "");
    if (host === "x.com" || host === "twitter.com") return "x";
    if (host.endsWith("artstation.com")) return "artstation";
  } catch {}
  return "other";
}

/** Saves the details. RLS makes sure only the owner can write. */
export async function savePinDetails(supabase: SupabaseClient, pinId: string, d: PinDetails): Promise<SavedDetails> {
  const { data: pin, error: findError } = await supabase.from("pins").select("artist_id").eq("id", pinId).single();
  if (findError) throw new Error(findError.message);

  // Artist
  const { name, handle, url: profileUrl, scope } = d.artist;
  let artistId: string | null = pin.artist_id;
  if (!name && !handle && !profileUrl) {
    // Empty artist = remove the credit from this pin only, whichever option was
    // picked; never blank out an artist who's credited on other artworks.
    artistId = null;
  } else if (scope === "all" && artistId) {
    const { error } = await supabase
      .from("artists")
      .update({ display_name: orNull(name), handle: orNull(handle), profile_url: orNull(profileUrl) })
      .eq("id", artistId);
    if (error) throw new Error(`Couldn't update artist: ${error.message}`);
  } else {
    let found: string | undefined;
    if (handle) {
      // Exact handle match, any case. Escape LIKE wildcards: handles often contain "_".
      const { data } = await supabase
        .from("artists")
        .select("id")
        .ilike("handle", handle.replace(/[\\%_]/g, "\\$&"))
        .order("created_at")
        .limit(1)
        .maybeSingle();
      found = data?.id;
    }
    if (found) {
      artistId = found;
    } else {
      const { data, error } = await supabase
        .from("artists")
        .insert({
          platform: platformOf(profileUrl),
          handle: orNull(handle),
          display_name: orNull(name),
          profile_url: orNull(profileUrl),
        })
        .select("id")
        .single();
      if (error) throw new Error(`Couldn't create artist: ${error.message}`);
      artistId = data.id;
    }
  }

  // Pin text
  const { error: pinError } = await supabase
    .from("pins")
    .update({
      title: orNull(d.title),
      post_text: orNull(d.postText),
      notes: orNull(d.notes),
      source_url: orNull(d.sourceUrl),
      artist_id: artistId,
    })
    .eq("id", pinId);
  if (pinError) throw new Error(pinError.message);

  // Tags: add new ones, then drop the ones that were removed.
  if (d.tags.length) {
    const { data: rows, error } = await supabase
      .from("tags")
      .upsert(d.tags.map((n) => ({ name: n })), { onConflict: "name" })
      .select("id");
    if (error) throw new Error(`Couldn't save tags: ${error.message}`);
    const { error: linkError } = await supabase
      .from("pin_tags")
      .upsert(rows.map((r) => ({ pin_id: pinId, tag_id: r.id, origin: "manual" })), {
        onConflict: "pin_id,tag_id",
        ignoreDuplicates: true,
      });
    if (linkError) throw new Error(`Couldn't tag pin: ${linkError.message}`);
    const keep = rows.map((r) => r.id);
    const { error: dropError } = await supabase
      .from("pin_tags")
      .delete()
      .eq("pin_id", pinId)
      .not("tag_id", "in", `(${keep.join(",")})`);
    if (dropError) throw new Error(`Couldn't remove tags: ${dropError.message}`);
  } else {
    const { error } = await supabase.from("pin_tags").delete().eq("pin_id", pinId);
    if (error) throw new Error(`Couldn't remove tags: ${error.message}`);
  }

  // What the board should show now (same rules as loading pins).
  let artist = null;
  if (artistId) {
    const { data } = await supabase.from("artists").select("handle, display_name, profile_url").eq("id", artistId).single();
    artist = data;
  }
  return {
    artistId,
    artistName: artist?.display_name || (artist?.handle ? `@${artist.handle}` : null),
    artistHandle: artist?.handle ?? null,
    artistUrl: artist?.profile_url ?? null,
    tags: d.tags,
  };
}
