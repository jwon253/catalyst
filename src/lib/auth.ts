import "server-only";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseEnv } from "@/lib/supabase/env";

/** The signed-in user, or null. Reads cookies, so call it inside <Suspense>. */
export async function getUser() {
  if (!hasSupabaseEnv) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
}

/** True only for the account listed in the app_owner table. */
export async function isOwner() {
  if (!hasSupabaseEnv) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_owner");
  return !error && data === true;
}
