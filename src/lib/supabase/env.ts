export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  "";

export const hasSupabaseEnv = Boolean(SUPABASE_URL && SUPABASE_KEY);

/** Public URL of a file in the "pins" storage bucket. */
export function pinImageUrl(path: string) {
  return `${SUPABASE_URL}/storage/v1/object/public/pins/${path}`;
}
