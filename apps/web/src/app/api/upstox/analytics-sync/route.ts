import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { OtherOwnerError } from "@/lib/data-owner";
import { importUpstox } from "@/lib/upstox-import";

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
  try {
    const { trades: t, holdings: h } = await importUpstox(supabase, auth.user.id, token.data, "Upstox (analytics token)");
    if ("error" in t && "error" in h) return back("error", { reason: `${h.error}; trades: ${t.error}` });
    return back("done", {
      found: "found" in t ? String(t.found) : "0",
      added: "found" in t ? String(t.added) : "0",
      ...("error" in t ? { treason: t.error } : {}),
      holdings: "count" in h ? String(h.count) : "failed",
      hreason: "error" in h ? h.error : "",
    });
  } catch (e) {
    return e instanceof OtherOwnerError ? back("other-owner") : back("error", { reason: (e as Error).message });
  }
}
