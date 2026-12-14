import type { SupabaseClient } from "@supabase/supabase-js";
import { pinImageUrl } from "@/lib/supabase/env";
import type { BoardPin } from "@/components/pin-board";

/** How many pins the board loads at a time (first page and each scroll). */
export const PAGE_SIZE = 100;

/**
 * Boards that aren't a category: "hidden" = only hidden pins (the owner's
 * Hidden page), "unsorted" = only pins that aren't in any category,
 * "parked" = only parked pins (the owner's Parked page). Parked pins appear
 * nowhere else.
 */
export type PinFilter = "hidden" | "unsorted" | "parked";
export const PIN_FILTERS: PinFilter[] = ["hidden", "unsorted", "parked"];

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
  source_url: string | null;
  artist_id: string | null;
  artist: { handle: string | null; display_name: string | null; profile_url: string | null } | null;
  pin_tags: { tag: { name: string } | null }[];
  cats: { board_id: string }[];
};

const COLUMNS = `id, created_at, storage_path, thumb_path, width, height, title, post_text, notes, posted_at, hidden, parked, source_url, artist_id,
  artist:artists(handle, display_name, profile_url),
  pin_tags(tag:tags(name)),
  cats:board_pins(board_id)`;

/**
 * One page of pins, newest first. With `boardId`, only pins in that category.
 * `withTotal` also counts every matching pin (used for the first page).
 * Paging uses the last pin's (created_at, id) rather than an offset, so pins
 * added or removed meanwhile don't cause repeats or gaps.
 */
export async function loadPins(
  supabase: SupabaseClient,
  opts: {
    boardId?: string;
    filter?: PinFilter;
    slugById: Map<string, string>;
    after?: PinCursor;
    withTotal?: boolean;
    /** Leave out hidden pins (the owner's "only on the Hidden tab" setting). */
    excludeHidden?: boolean;
  },
) {
  const { boardId, filter, slugById, after, withTotal, excludeHidden } = opts;

  // For a category page, an inner join keeps only pins in that board.
  let query = supabase
    .from("pins")
    .select(boardId ? `${COLUMNS}, only:board_pins!inner(board_id)` : COLUMNS, withTotal ? { count: "exact" } : undefined);
  if (boardId) query = query.eq("only.board_id", boardId);
  query = query.eq("parked", filter === "parked");
  if (filter === "hidden") query = query.eq("hidden", true);
  else if (excludeHidden && filter !== "parked") query = query.eq("hidden", false);
  // Null embed = the pin has no board_pins rows at all.
  if (filter === "unsorted") query = query.is("cats", null);
  if (after) {
    query = query.or(`created_at.lt."${after.createdAt}",and(created_at.eq."${after.createdAt}",id.lt.${after.id})`);
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE)
    .overrideTypes<PinRow[], { merge: false }>();

  if (error) return { error: error.message } as const;

  const rows = data ?? [];
  const last = rows.at(-1);
  return {
    pins: rows.map((p) => toBoardPin(p, slugById)),
    total: count ?? null,
    next: rows.length === PAGE_SIZE && last ? { createdAt: last.created_at, id: last.id } : null,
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
    sourceUrl: p.source_url,
    artistId: p.artist_id,
    artistName: p.artist?.display_name || (p.artist?.handle ? `@${p.artist.handle}` : null),
    artistHandle: p.artist?.handle ?? null,
    artistUrl: p.artist?.profile_url ?? null,
    tags: p.pin_tags.map((t) => t.tag?.name).filter((n): n is string => !!n),
    categories: p.cats.map((c) => slugById.get(c.board_id)).filter((s): s is string => !!s),
  };
}
