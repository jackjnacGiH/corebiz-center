const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://owoedccmuqnzdtxvywgt.supabase.co";

function getSupabaseAuthStorageKey(): string {
  try {
    const ref = new URL(SUPABASE_URL).hostname.split(".")[0];
    return `sb-${ref}-auth-token`;
  } catch {
    return "sb-owoedccmuqnzdtxvywgt-auth-token";
  }
}

export const SUPABASE_AUTH_STORAGE_KEY = getSupabaseAuthStorageKey();

/**
 * Lightweight synchronous check for a persisted Supabase auth session.
 * Keeps public storefront routes from loading @supabase/supabase-js for guests.
 */
export function hasStoredSupabaseSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(SUPABASE_AUTH_STORAGE_KEY);
    if (!raw || raw === "null") return false;
    const parsed = JSON.parse(raw) as {
      access_token?: unknown;
      currentSession?: { access_token?: unknown };
    } | null;
    return Boolean(parsed?.access_token || parsed?.currentSession?.access_token);
  } catch {
    return false;
  }
}
