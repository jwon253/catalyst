import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isCategory } from "@/lib/categories";

/** Keeps only known category slugs, de-duplicated. */
export function cleanCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === "string" && isCategory(v)))];
}

/** Maps category slugs to `boards` row ids. Throws if a category row is missing. */
async function boardIds(supabase: SupabaseClient, slugs: string[]) {
  if (!slugs.length) return [];
  const { data, error } = await supabase.from("boards").select("id, slug").in("slug", slugs);
  if (error) throw new Error(`Couldn't load categories: ${error.message}`);
  if ((data?.length ?? 0) < slugs.length) {
    const found = new Set(data?.map((b) => b.slug));
    const missing = slugs.filter((s) => !found.has(s)).join(", ");
    throw new Error(`Category not set up in the database: ${missing}. Run the categories SQL from the README.`);
  }
  return data!.map((b) => b.id as string);
}

/** Adds pins to the given categories (keeps any they're already in). */
export async function addPinsToCategories(supabase: SupabaseClient, pinIds: string[], slugs: string[]) {
  const ids = await boardIds(supabase, slugs);
  if (!ids.length || !pinIds.length) return;
  const rows = pinIds.flatMap((pin_id) => ids.map((board_id) => ({ pin_id, board_id })));
  const { error } = await supabase
    .from("board_pins")
    .upsert(rows, { onConflict: "board_id,pin_id", ignoreDuplicates: true });
  if (error) throw new Error(`Couldn't add to categories: ${error.message}`);
}

/** Makes a pin's categories exactly `slugs`. */
export async function setPinCategories(supabase: SupabaseClient, pinId: string, slugs: string[]) {
  const ids = await boardIds(supabase, slugs);

  let remove = supabase.from("board_pins").delete().eq("pin_id", pinId);
  if (ids.length) remove = remove.not("board_id", "in", `(${ids.join(",")})`);
  const { error } = await remove;
  if (error) throw new Error(`Couldn't update categories: ${error.message}`);

  await addPinsToCategories(supabase, [pinId], slugs);
}
