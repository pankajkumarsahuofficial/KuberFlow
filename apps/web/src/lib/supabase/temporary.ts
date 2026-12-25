import { isAuthRetryableFetchError } from "@supabase/supabase-js";

/** True when the login check failed because of the network or the server, not because the login is over. */
export function isTemporaryAuthError(error: unknown): boolean {
  if (!error) return false;
  const status = (error as { status?: number }).status ?? 0;
  return isAuthRetryableFetchError(error) || status === 429 || status >= 500;
}
