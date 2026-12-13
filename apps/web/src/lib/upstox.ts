import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The Upstox app to use for this user: their own app saved in Settings (secret kept in Supabase Vault),
 * otherwise the site's app from environment variables. Never sent to the browser.
 */
export async function upstoxConfig(supabase: SupabaseClient): Promise<{ key: string; secret: string } | null> {
  const own = await supabase.from("broker_credentials").select("api_key").eq("broker", "upstox").maybeSingle();
  if (!own.error && own.data?.api_key) {
    const secret = await supabase.rpc("get_broker_secret", { p_broker: "upstox" });
    if (!secret.error && typeof secret.data === "string" && secret.data) return { key: own.data.api_key, secret: secret.data };
  }
  const key = process.env.UPSTOX_API_KEY;
  const secret = process.env.UPSTOX_API_SECRET;
  return key && secret ? { key, secret } : null;
}

export const upstoxRedirect = (origin: string) => `${origin}/api/upstox/callback`;
export const STATE_COOKIE = "kf_upstox_state";
