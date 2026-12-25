import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { STATE_COOKIE, upstoxConfig, upstoxRedirect } from "@/lib/upstox";
import { OtherOwnerError } from "@/lib/data-owner";
import { importUpstox, why } from "@/lib/upstox-import";
import { saveUpstoxPnl } from "@/lib/upstox-pnl";

export const maxDuration = 60;

/**
 * Upstox sends the user back here after they log in on Upstox. We swap the one-time code for an access token,
 * read the trade history and the yearly profit and loss reports once, save them, and drop the token. The token is never stored.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const origin = url.origin;
  const back = (status: string, extra: Record<string, string> = {}) => {
    const u = new URL("/app/brokers", origin);
    u.searchParams.set("upstox", status);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    const res = NextResponse.redirect(u);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/upstox" });
    return res;
  };

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || state !== request.cookies.get(STATE_COOKIE)?.value) return back("cancelled");

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", origin));
  const cfg = await upstoxConfig(supabase);
  if (!cfg) return back("not-configured");

  const tokenRes = await fetch("https://api.upstox.com/v2/login/authorization/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: cfg.key,
      client_secret: cfg.secret,
      redirect_uri: upstoxRedirect(origin),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  if (!tokenRes.ok) return back("error", { reason: `Upstox login: ${await why(tokenRes)}` });
  const token = ((await tokenRes.json().catch(() => ({}))) as { access_token?: string }).access_token;
  if (!token) return back("error", { reason: "Upstox login gave no access token" });

  try {
    const { trades: t, holdings: h } = await importUpstox(supabase, auth.user.id, token, "Upstox (connected)");
    // Only after importUpstox has checked that this Upstox account is the login's own.
    const pnl = await saveUpstoxPnl(supabase, auth.user.id, token).catch(() => null);
    if ("error" in t && "error" in h && !pnl?.saved.length) return back("error", { reason: `${h.error}; trades: ${t.error}` });
    return back("done", {
      found: "found" in t ? String(t.found) : "0",
      added: "found" in t ? String(t.added) : "0",
      ...("error" in t ? { treason: t.error } : {}),
      holdings: "count" in h ? String(h.count) : "failed",
      ...("error" in h ? { hreason: h.error } : {}),
      ...(pnl?.saved.length ? { pnl: pnl.saved.join(", ") } : {}),
      ...(pnl?.empty.length ? { pnlnone: pnl.empty.join(", ") } : {}),
      ...(pnl?.failed.length ? { pnlfailed: pnl.failed.join(", "), pnlreason: pnl.reason ?? "" } : {}),
    });
  } catch (e) {
    if (e instanceof OtherOwnerError) return back("other-owner");
    return back("error", { reason: (e as Error).message });
  }
}
