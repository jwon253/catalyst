// NEXT_PUBLIC_ values are inlined at build time, so they must be read with
// literal process.env.NAME access (no dynamic keys).

/** Forgives common paste mistakes: surrounding spaces, quotes, trailing slash. */
const tidy = (v: string | undefined) =>
  (v ?? "").trim().replace(/^["']+|["']+$/g, "").trim();

const rawUrl = tidy(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/+$/, "");
const rawKey = tidy(
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

function isHttpUrl(s: string) {
  try {
    const u = new URL(s);
    // supabase.com is the dashboard, not the project API (<ref>.supabase.co).
    if (/(^|\.)supabase\.com$/.test(u.hostname)) return false;
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** Human-readable reason Supabase can't be used, or null when config is fine. */
export const supabaseEnvError: string | null = !rawUrl
  ? "NEXT_PUBLIC_SUPABASE_URL is not set."
  : !isHttpUrl(rawUrl)
    ? "NEXT_PUBLIC_SUPABASE_URL is not a valid URL. It should look like https://<project-ref>.supabase.co"
    : !rawKey
      ? "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set."
      : null;

export const hasSupabaseEnv = supabaseEnvError === null;
export const SUPABASE_URL = hasSupabaseEnv ? rawUrl : "";
export const SUPABASE_KEY = hasSupabaseEnv ? rawKey : "";

/** Public URL of a file in the "pins" storage bucket. */
export function pinImageUrl(path: string) {
  return `${SUPABASE_URL}/storage/v1/object/public/pins/${path}`;
}
