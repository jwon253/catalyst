"use server";

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { HIDE_HIDDEN_COOKIE } from "@/lib/hide-hidden";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { isCategory } from "@/lib/categories";
import { PIN_FILTERS, loadBoards, loadPins, type PinCursor, type PinFilter } from "./load";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Postgres timestamptz as Supabase returns it. Kept as a string: a JS Date would
// drop the microseconds and the next page would skip or repeat pins.
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Next page of the board, called by the board as you scroll. Visibility is
 * enforced by the database (RLS): visitors never receive hidden pins.
 */
export async function loadMorePins(category: string | null, after: PinCursor, filter?: PinFilter, artistId?: string) {
  if (!hasSupabaseEnv) return { error: "Supabase isn't configured." } as const;
  if (category !== null && !isCategory(category)) return { error: "Unknown category." } as const;
  if (filter !== undefined && !PIN_FILTERS.includes(filter)) {
    return { error: "Unknown filter." } as const;
  }
  if (artistId !== undefined && !UUID_RE.test(artistId)) return { error: "Bad artist." } as const;
  if (!UUID_RE.test(after?.id ?? "") || !TIMESTAMP_RE.test(after?.createdAt ?? "")) {
    return { error: "Bad cursor." } as const;
  }
  const cursor: PinCursor = { id: after.id, createdAt: after.createdAt };

  const supabase = await createClient();
  const b = await loadBoards(supabase);
  if ("error" in b) return { error: b.error } as const;
  const slugById = new Map(b.boards.map((x) => [x.id, x.slug]));
  const boardId = category ? b.boards.find((x) => x.slug === category)?.id : undefined;
  if (category && !boardId) return { error: "Category isn't set up." } as const;

  const excludeHidden = (await cookies()).get(HIDE_HIDDEN_COOKIE)?.value === "1";
  const page = await loadPins(supabase, { boardId, artistId, filter, slugById, after: cursor, excludeHidden });
  if ("error" in page) return { error: page.error } as const;
  return { pins: page.pins, next: page.next } as const;
}
