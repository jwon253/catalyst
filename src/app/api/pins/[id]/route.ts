import { isOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PATCH /api/pins/<id>  { "hidden": true | false }
 * Updates a pin. Owner only (RLS enforces this too).
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/pins/[id]">) {
  if (!(await isOwner())) {
    return Response.json({ error: "Not authorised" }, { status: 401 });
  }

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return Response.json({ error: "Invalid pin id" }, { status: 400 });

  let hidden: unknown;
  try {
    ({ hidden } = await request.json());
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (typeof hidden !== "boolean") {
    return Response.json({ error: 'Send JSON like { "hidden": true }' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pins")
    .update({ hidden })
    .eq("id", id)
    .select("id, hidden")
    .maybeSingle();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!data) return Response.json({ error: "Pin not found" }, { status: 404 });
  return Response.json(data);
}
