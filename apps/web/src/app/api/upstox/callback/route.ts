import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { STATE_COOKIE, upstoxConfig, upstoxRedirect } from "@/lib/upstox";
import { importUpstoxTrades } from "@/lib/upstox-import";
import { mapKiteHoldings, mapMfHoldings, type BrokerMfHolding, type KiteHolding } from "@kuberflow/core";

export const maxDuration = 60;

/**
 * Upstox sends the user back here after they log in on Upstox. We swap the one-time code for an access token,
 * read the trade history once, save the trades, and drop the token. The token is never stored.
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
  const token = ((await tokenRes.json().catch(() => ({}))) as { access_token?: string }).access_token;
  if (!tokenRes.ok || !token) return back("error", { reason: `login ${tokenRes.status}` });

  try {
    // Holdings: today's snapshot from Upstox (same fields as Kite), so Portfolio shows what you really hold,
    // even shares bought before the trade history starts.
    let held = 0;
    const hRes = await fetch("https://api.upstox.com/v2/portfolio/long-term-holdings", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    // Mutual funds bought through Upstox (best effort: skipped if Upstox refuses).
    const mfRes = await fetch("https://api.upstox.com/v2/mf/holdings", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    }).catch(() => null);
    const mf = mfRes?.ok ? mapMfHoldings((((await mfRes.json()) as { data?: BrokerMfHolding[] }).data ?? []) as BrokerMfHolding[]) : [];
    if (hRes.ok) {
      const shares = mapKiteHoldings((((await hRes.json()) as { data?: KiteHolding[] }).data ?? []) as KiteHolding[]);
      const holdings = [...shares.map((h) => ({ ...h, kind: "EQ" })), ...mf.map((h) => ({ ...h, kind: "MF" }))];
      const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
      await supabase.from("statement_holdings").delete().eq("source", "upstox").eq("as_on", today);
      if (holdings.length) {
        const { error } = await supabase.from("statement_holdings").upsert(
          holdings.map((h) => ({
            user_id: auth.user.id,
            source: "upstox",
            as_on: today,
            isin: h.isin,
            name: h.name,
            kind: h.kind,
            qty: h.qty,
            price: h.price,
            value_paise: h.valuePaise,
          })),
          { onConflict: "user_id,source,as_on,isin" },
        );
        if (error) return back("error", { reason: error.message });
      }
      held = holdings.length;
    }
    const r = await importUpstoxTrades(supabase, auth.user.id, token, "Upstox (connected)");
    return back("done", { found: String(r.found), added: String(r.added), holdings: hRes.ok ? String(held) : "failed" });
  } catch (e) {
    return back("error", { reason: (e as Error).message });
  }
}
