import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** The user's own Kite Connect app saved in Settings (secret kept in Supabase Vault). Never sent to the browser. */
export async function zerodhaConfig(supabase: SupabaseClient): Promise<{ key: string; secret: string } | null> {
  const own = await supabase.from("broker_credentials").select("api_key").eq("broker", "zerodha").maybeSingle();
  if (own.error || !own.data?.api_key) return null;
  const secret = await supabase.rpc("get_broker_secret", { p_broker: "zerodha" });
  return !secret.error && typeof secret.data === "string" && secret.data ? { key: own.data.api_key, secret: secret.data } : null;
}

export const ZERODHA_STATE_COOKIE = "kf_zerodha_state";
