import { isOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cleanCategories, setPinCategories } from "@/lib/pins/categories-server";
import { removeImages } from "@/lib/pins/image-store";
import { parseDetails, savePinDetails, type PinDetails, type SavedDetails } from "@/lib/pins/edit";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PATCH /api/pins/<id>
 *   { "hidden": true | false }            show/hide from public
 *   { "parked": true | false }            move to / back from the Parked tab
 *   { "pinned": true | false }            show first on every board it's on
 *   { "cover": true | false }             one of its artist's card covers (max 3)
 *   { "categories": ["studies", "colour"] } replace the pin's categories
 *   { "details": { title, postText, notes, sourceUrl, tags, artist } }
 *                                           edit the text details (see lib/pins/edit.ts)
 * Any combination. Owner only (RLS enforces this too).
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/pins/[id]">) {
  if (!(await isOwner())) {
    return Response.json({ error: "Not authorised" }, { status: 401 });
  }

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return Response.json({ error: "Invalid pin id" }, { status: 400 });

  let body: {
    hidden?: unknown;
    parked?: unknown;
    pinned?: unknown;
    cover?: unknown;
    categories?: unknown;
    details?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const hasHidden = typeof body?.hidden === "boolean";
  const hasParked = typeof body?.parked === "boolean";
  const hasPinned = typeof body?.pinned === "boolean";
  const hasCover = typeof body?.cover === "boolean";
  const hasCategories = Array.isArray(body?.categories);
  let details: PinDetails | null = null;
  if (body?.details !== undefined) {
    try {
      details = parseDetails(body.details);
    } catch (err) {
      return Response.json({ error: err instanceof Error ? err.message : "Invalid details" }, { status: 400 });
    }
  }
  if (!hasHidden && !hasParked && !hasPinned && !hasCover && !hasCategories && !details) {
    return Response.json(
      { error: 'Send JSON like { "hidden": true }, { "categories": ["studies"] } or { "details": {...} }' },
      { status: 400 },
    );
  }

  const supabase = await createClient();

  // Confirms the pin exists (and that RLS lets us see it) before changing anything.
  const { data: pin, error: findError } = await supabase
    .from("pins")
    .select("id, artist_id, cover_at")
    .eq("id", id)
    .maybeSingle();
  if (findError) return Response.json({ error: findError.message }, { status: 500 });
  if (!pin) return Response.json({ error: "Pin not found" }, { status: 404 });

  // An artist card has room for 3 covers.
  if (hasCover && body.cover && !pin.cover_at) {
    if (!pin.artist_id) return Response.json({ error: "Credit an artist before using it as a cover" }, { status: 400 });
    const { count, error } = await supabase
      .from("pins")
      .select("id", { count: "exact", head: true })
      .eq("artist_id", pin.artist_id)
      .not("cover_at", "is", null);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    if ((count ?? 0) >= 3) {
      return Response.json({ error: "This artist already has 3 covers. Remove one first." }, { status: 409 });
    }
  }

  let saved: SavedDetails | null = null;
  try {
    if (details) saved = await savePinDetails(supabase, id, details);
    if (hasHidden || hasParked || hasPinned || hasCover) {
      const { error } = await supabase
        .from("pins")
        .update({
          ...(hasHidden && { hidden: body.hidden }),
          ...(hasParked && { parked: body.parked }),
          ...(hasPinned && { pinned_at: body.pinned ? new Date().toISOString() : null }),
          // Keep the original time when re-ticking, so the cover order stays put.
          ...(hasCover && { cover_at: body.cover ? (pin.cover_at ?? new Date().toISOString()) : null }),
        })
        .eq("id", id);
      if (error) throw new Error(error.message);
    }
    if (hasCategories) {
      await setPinCategories(supabase, id, cleanCategories(body.categories));
    }
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Update failed" }, { status: 500 });
  }

  return Response.json({ ok: true, ...(saved && { details: saved }) });
}

/**
 * DELETE /api/pins/<id>
 * Permanently removes a pin and its images. Only parked pins can be removed,
 * so nothing is deleted straight from the board. Owner only.
 */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/pins/[id]">) {
  if (!(await isOwner())) {
    return Response.json({ error: "Not authorised" }, { status: 401 });
  }
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return Response.json({ error: "Invalid pin id" }, { status: 400 });

  const supabase = await createClient();
  const { data: pin, error: findError } = await supabase
    .from("pins")
    .select("storage_path, thumb_path, parked")
    .eq("id", id)
    .maybeSingle();
  if (findError) return Response.json({ error: findError.message }, { status: 500 });
  if (!pin) return Response.json({ error: "Pin not found" }, { status: 404 });
  if (!pin.parked) return Response.json({ error: "Park the artwork before removing it" }, { status: 409 });

  // Tags and category links are removed with it (on delete cascade).
  const { data: gone, error } = await supabase.from("pins").delete().eq("id", id).eq("parked", true).select("id");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  // A delete blocked by permissions doesn't error, it just removes nothing.
  if (!gone?.length) return Response.json({ error: "Couldn't remove the artwork" }, { status: 500 });

  // Images go after the row, so a failure here never leaves a pin without its image.
  await removeImages(supabase, [pin.storage_path, pin.thumb_path].filter((p): p is string => !!p));
  return Response.json({ ok: true });
}
