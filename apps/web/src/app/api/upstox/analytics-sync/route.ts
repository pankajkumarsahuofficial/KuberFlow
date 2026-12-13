import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { importUpstoxTrades } from "@/lib/upstox-import";

export const maxDuration = 60;

/** Fetches Upstox trade history with the user's read-only Analytics Token (saved encrypted in Settings). No login needed. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = (status: string, extra: Record<string, string> = {}) => {
    const u = new URL("/app/portfolio/import", origin);
    u.searchParams.set("upstox", status);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    return NextResponse.redirect(u);
  };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", origin));
  const token = await supabase.rpc("get_broker_secret", { p_broker: "upstox_analytics" });
  if (token.error || typeof token.data !== "string" || !token.data) return back("no-token");
  try {
    const r = await importUpstoxTrades(supabase, auth.user.id, token.data, "Upstox (analytics token)");
    return back("done", { found: String(r.found), added: String(r.added) });
  } catch (e) {
    return back("error", { reason: (e as Error).message });
  }
}
