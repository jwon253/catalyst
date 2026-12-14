import type { SupabaseClient } from "@supabase/supabase-js";
import { pinImageUrl } from "@/lib/supabase/env";
import type { BoardPin } from "@/components/pin-board";

/** How many pins the board loads at a time (first page and each scroll). */
export const PAGE_SIZE = 100;

/**
 * Boards that aren't a category: "hidden" = only hidden pins (the owner's
 * Hidden page), "unsorted" = only pins that aren't in any category,
 * "parked" = only parked pins (the owner's Parked page; parked pins appear
 * nowhere else), "uncredited" = only pins with no artist credited.
 */
export type PinFilter = "hidden" | "unsorted" | "parked" | "uncredited";
export const PIN_FILTERS: PinFilter[] = ["hidden", "unsorted", "parked", "uncredited"];

/** Position after the last pin loaded; the next page starts just after it. */
export type PinCursor = { createdAt: string; id: string };

type PinRow = {
  id: string;
  created_at: string;
  storage_path: string;
  thumb_path: string | null;
  width: number | null;
  height: number | null;
  title: string | null;
  post_text: string | null;
  notes: string | null;
  posted_at: string | null;
  hidden: boolean;
  parked: boolean;
  pinned_at: string | null;
  cover_at: string | null;
  source_url: string | null;
  artist_id: string | null;
  artist: { handle: string | null; display_name: string | null; profile_url: string | null } | null;
  pin_tags: { tag: { name: string } | null }[];
  cats: { board_id: string }[];
};

const COLUMNS = `id, created_at, storage_path, thumb_path, width, height, title, post_text, notes, posted_at, hidden, parked, pinned_at, cover_at, source_url, artist_id,
  artist:artists(handle, display_name, profile_url),
  pin_tags(tag:tags(name)),
  cats:board_pins(board_id)`;

/** Most pinned artworks shown at the top of one board. */
const MAX_PINNED = 100;

/**
 * One page of pins, newest first. With `boardId`, only pins in that category.
 * `withTotal` also counts every matching pin (used for the first page).
 * Pinned artworks (pinned_at set) come first, most recently pinned first, on
 * the first page only; the pages after it hold the rest, newest first.
 * Paging uses the last pin's (created_at, id) rather than an offset, so pins
 * added or removed meanwhile don't cause repeats or gaps.
 */
export async function loadPins(
  supabase: SupabaseClient,
  opts: {
    boardId?: string;
    /** Only pins credited to this artist. */
    artistId?: string;
    filter?: PinFilter;
    slugById: Map<string, string>;
    after?: PinCursor;
    withTotal?: boolean;
    /** Leave out hidden pins (the owner's "only on the Hidden tab" setting). */
    excludeHidden?: boolean;
  },
) {
  const { boardId, artistId, filter, slugById, after, withTotal, excludeHidden } = opts;

  const base = (count: boolean) => {
    // For a category page, an inner join keeps only pins in that board.
    let query = supabase
      .from("pins")
      .select(boardId ? `${COLUMNS}, only:board_pins!inner(board_id)` : COLUMNS, count ? { count: "exact" } : undefined);
    if (boardId) query = query.eq("only.board_id", boardId);
    if (artistId) query = query.eq("artist_id", artistId);
    query = query.eq("parked", filter === "parked");
    if (filter === "hidden") query = query.eq("hidden", true);
    else if (excludeHidden && filter !== "parked") query = query.eq("hidden", false);
    if (filter === "uncredited") query = query.is("artist_id", null);
    // Null embed = the pin has no board_pins rows at all.
    if (filter === "unsorted") query = query.is("cats", null);
    return query;
  };

  let query = base(!!withTotal).is("pinned_at", null);
  if (after) {
    query = query.or(`created_at.lt."${after.createdAt}",and(created_at.eq."${after.createdAt}",id.lt.${after.id})`);
  }

  const [page, pinned] = await Promise.all([
    query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE)
      .overrideTypes<PinRow[], { merge: false }>(),
    after
      ? null
      : base(false)
          .not("pinned_at", "is", null)
          .order("pinned_at", { ascending: false })
          .limit(MAX_PINNED)
          .overrideTypes<PinRow[], { merge: false }>(),
  ]);

  if (page.error) return { error: page.error.message } as const;
  if (pinned?.error) return { error: pinned.error.message } as const;

  const rows = page.data ?? [];
  const top = pinned?.data ?? [];
  const last = rows.at(-1);
  return {
    pins: [...top, ...rows].map((p) => toBoardPin(p, slugById)),
    total: page.count === null ? null : page.count + top.length,
    next: rows.length === PAGE_SIZE && last ? { createdAt: last.created_at, id: last.id } : null,
  } as const;
}

export type ArtistSummary = {
  id: string;
  name: string;
  handle: string | null;
  count: number;
  /** Card preview thumbnails: chosen covers first, then their newest artworks. */
  previews: string[];
};

const PREVIEWS = 3;
const PAGE = 1000; // PostgREST returns at most 1000 rows per request

/** Reads every row of a query, fetching all 1000-row pages at once. */
type Failure = { message: string } | null;
async function readAll<T>(
  count: () => PromiseLike<{ count: number | null; error: Failure }>,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: Failure }>,
) {
  const head = await count();
  if (head.error) throw new Error(head.error.message);
  const pages = await Promise.all(
    Array.from({ length: Math.ceil((head.count ?? 0) / PAGE) }, (_, i) => page(i * PAGE, i * PAGE + PAGE - 1)),
  );
  return pages.flatMap((r) => {
    if (r.error) throw new Error(r.error.message);
    return r.data ?? [];
  });
}

/**
 * Every artist with at least one artwork on the board, most artworks first.
 * Parked artworks don't count; hidden ones only count for the owner (RLS),
 * and not when they've chosen to keep hidden artworks on the Hidden tab.
 */
export async function loadArtists(supabase: SupabaseClient, opts: { excludeHidden?: boolean } = {}) {
  type PinRow = { artist_id: string; thumb_path: string | null; storage_path: string; cover_at: string | null };
  type ArtistRow = { id: string; handle: string | null; display_name: string | null };
  const pinQuery = (columns: string, head = false) => {
    let q = supabase
      .from("pins")
      .select(columns, head ? { count: "exact", head: true } : undefined)
      .eq("parked", false)
      .not("artist_id", "is", null);
    if (opts.excludeHidden) q = q.eq("hidden", false);
    return q;
  };

  // Artworks with no artist credited (e.g. reposts whose original artist is unknown).
  const uncreditedQuery = () => {
    let q = supabase
      .from("pins")
      .select("thumb_path, storage_path", { count: "exact" })
      .eq("parked", false)
      .is("artist_id", null);
    if (opts.excludeHidden) q = q.eq("hidden", false);
    return q
      .order("created_at", { ascending: false })
      .limit(PREVIEWS)
      .overrideTypes<{ thumb_path: string | null; storage_path: string }[], { merge: false }>();
  };

  let pins: PinRow[];
  let artistRows: ArtistRow[];
  let uncredited: { count: number; previews: string[] };
  try {
    // Everything is read at the same time, the big lists in parallel pages.
    let none;
    [pins, artistRows, none] = await Promise.all([
      readAll<PinRow>(
        () => pinQuery("id", true),
        (from, to) =>
          pinQuery("artist_id, thumb_path, storage_path, cover_at")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to)
            .overrideTypes<PinRow[], { merge: false }>(),
      ),
      readAll<ArtistRow>(
        () => supabase.from("artists").select("id", { count: "exact", head: true }),
        (from, to) =>
          supabase
            .from("artists")
            .select("id, handle, display_name")
            .order("id")
            .range(from, to)
            .overrideTypes<ArtistRow[], { merge: false }>(),
      ),
      uncreditedQuery(),
    ]);
    if (none.error) throw new Error(none.error.message);
    uncredited = {
      count: none.count ?? 0,
      previews: (none.data ?? []).map((p) => pinImageUrl(p.thumb_path ?? p.storage_path)),
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't load artists" } as const;
  }

  // Pins arrive newest first. Covers you picked go first (in the order you
  // picked them); any spaces left are filled with the newest artworks.
  const byArtist = new Map<string, { count: number; covers: PinRow[]; latest: PinRow[] }>();
  for (const p of pins) {
    const a = byArtist.get(p.artist_id) ?? { count: 0, covers: [], latest: [] };
    a.count++;
    if (p.cover_at) a.covers.push(p);
    else if (a.latest.length < PREVIEWS) a.latest.push(p);
    byArtist.set(p.artist_id, a);
  }
  const previewsOf = (a: { covers: PinRow[]; latest: PinRow[] }) =>
    [...a.covers.sort((x, y) => x.cover_at!.localeCompare(y.cover_at!)), ...a.latest]
      .slice(0, PREVIEWS)
      .map((p) => pinImageUrl(p.thumb_path ?? p.storage_path));

  const artists: ArtistSummary[] = [];
  for (const a of artistRows) {
    const stats = byArtist.get(a.id);
    if (!stats) continue; // no artworks on the board
    const name = a.display_name || (a.handle ? `@${a.handle}` : "Unknown artist");
    artists.push({ id: a.id, name, handle: a.handle, count: stats.count, previews: previewsOf(stats) });
  }
  artists.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { artists, uncredited } as const;
}

/** One artist, for the top of their page. */
export async function loadArtist(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase
    .from("artists")
    .select("id, handle, display_name, profile_url")
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: error.message } as const;
  if (!data) return { artist: null } as const;
  return {
    artist: {
      id: data.id as string,
      name: (data.display_name as string | null) || (data.handle ? `@${data.handle}` : "Unknown artist"),
      handle: data.handle as string | null,
      url: data.profile_url as string | null,
    },
  } as const;
}

/** Board id <-> slug for every category. */
export async function loadBoards(supabase: SupabaseClient) {
  const { data, error } = await supabase.from("boards").select("id, slug");
  if (error) return { error: error.message } as const;
  return { boards: data as { id: string; slug: string }[] } as const;
}

function toBoardPin(p: PinRow, slugById: Map<string, string>): BoardPin {
  return {
    id: p.id,
    thumbUrl: pinImageUrl(p.thumb_path ?? p.storage_path),
    fullUrl: pinImageUrl(p.storage_path),
    width: p.width,
    height: p.height,
    title: p.title,
    postText: p.post_text,
    notes: p.notes,
    postedAt: p.posted_at,
    hidden: p.hidden,
    parked: p.parked,
    pinned: p.pinned_at !== null,
    cover: p.cover_at !== null,
    sourceUrl: p.source_url,
    artistId: p.artist_id,
    artistName: p.artist?.display_name || (p.artist?.handle ? `@${p.artist.handle}` : null),
    artistHandle: p.artist?.handle ?? null,
    artistUrl: p.artist?.profile_url ?? null,
    tags: p.pin_tags.map((t) => t.tag?.name).filter((n): n is string => !!n),
    categories: p.cats.map((c) => slugById.get(c.board_id)).filter((s): s is string => !!s),
  };
}
