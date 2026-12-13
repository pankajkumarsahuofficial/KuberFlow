import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { importUpstoxHoldings, importUpstoxTrades } from "@/lib/upstox-import";

export const maxDuration = 60;

/** Fetches Upstox holdings and trade history with the user's read-only Analytics Token (saved encrypted in Settings). No login needed. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = (status: string, extra: Record<string, string> = {}) => {
    const u = new URL("/app/brokers", origin);
    u.searchParams.set("upstox", status);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    return NextResponse.redirect(u);
  };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", origin));
  const token = await supabase.rpc("get_broker_secret", { p_broker: "upstox_analytics" });
  if (token.error || typeof token.data !== "string" || !token.data) return back("no-token");
  const h = await importUpstoxHoldings(supabase, auth.user.id, token.data);
  try {
    const r = await importUpstoxTrades(supabase, auth.user.id, token.data, "Upstox (analytics token)");
    return back("done", { found: String(r.found), added: String(r.added), holdings: "count" in h ? String(h.count) : "failed", hreason: "error" in h ? h.error : "" });
  } catch (e) {
    if ("count" in h) return back("done", { found: "0", added: "0", holdings: String(h.count), treason: (e as Error).message });
    return back("error", { reason: `${h.error}; trades: ${(e as Error).message}` });
  }
}
