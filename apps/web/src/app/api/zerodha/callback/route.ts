import { mapKiteHoldings, mapKiteTrades, mapMfHoldings, markDuplicates, type BrokerMfHolding, type KiteHolding, type KiteTrade } from "@kuberflow/core";
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { createClient } from "@/lib/supabase/server";
import { ZERODHA_STATE_COOKIE, zerodhaConfig } from "@/lib/zerodha";

export const maxDuration = 60;

/**
 * Zerodha sends the user back here after they log in on Kite. We swap the one-time request token for an access token,
 * read holdings and today's trades once, save them, and drop the token. The token is never stored.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const origin = url.origin;
  const back = (status: string, extra: Record<string, string> = {}) => {
    const u = new URL("/app/brokers", origin);
    u.searchParams.set("zerodha", status);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    const res = NextResponse.redirect(u);
    res.cookies.delete({ name: ZERODHA_STATE_COOKIE, path: "/api/zerodha" });
    return res;
  };

  const requestToken = url.searchParams.get("request_token");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("status") !== "success" || !requestToken || !state || state !== request.cookies.get(ZERODHA_STATE_COOKIE)?.value) {
    return back("cancelled");
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", origin));
  const cfg = await zerodhaConfig(supabase);
  if (!cfg) return back("not-configured");

  const tokenRes = await fetch("https://api.kite.trade/session/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Kite-Version": "3" },
    body: new URLSearchParams({
      api_key: cfg.key,
      request_token: requestToken,
      checksum: createHash("sha256").update(cfg.key + requestToken + cfg.secret).digest("hex"),
    }),
    cache: "no-store",
  });
  const session = ((await tokenRes.json().catch(() => ({}))) as { data?: { access_token?: string; user_id?: string; user_name?: string } }).data;
  const token = session?.access_token;
  if (!tokenRes.ok || !token) return back("error", { reason: `login ${tokenRes.status}` });

  const kite = async <T,>(path: string): Promise<T[]> => {
    const r = await fetch(`https://api.kite.trade${path}`, {
      headers: { Authorization: `token ${cfg.key}:${token}`, "X-Kite-Version": "3" },
      cache: "no-store",
    });
    if (!r.ok) throw new Error(`${path} ${r.status}`);
    return ((await r.json()) as { data?: T[] }).data ?? [];
  };

  let rawHoldings: KiteHolding[];
  let rawTrades: KiteTrade[];
  try {
    [rawHoldings, rawTrades] = await Promise.all([kite<KiteHolding>("/portfolio/holdings"), kite<KiteTrade>("/trades")]);
  } catch (e) {
    return back("error", { reason: (e as Error).message });
  }
  // Mutual funds bought through Zerodha Coin (best effort).
  const mf = mapMfHoldings(await kite<BrokerMfHolding>("/mf/holdings").catch(() => [] as BrokerMfHolding[]));
  // Best effort: ask Zerodha to end this access token now that we are done.
  void fetch(`https://api.kite.trade/session/token?api_key=${encodeURIComponent(cfg.key)}&access_token=${encodeURIComponent(token)}`, {
    method: "DELETE",
    headers: { "X-Kite-Version": "3" },
  }).catch(() => undefined);

  const owner = { ids: session.user_id ? [session.user_id.toUpperCase()] : [], name: session.user_name ?? null };
  try {
    if (!(await mayBeSaved(supabase, auth.user.id, "zerodha", owner))) return back("other-owner");
  } catch (e) {
    return back("error", { reason: (e as Error).message });
  }

  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

  // Holdings: today's snapshot, shown on Portfolio next to the quantity worked out from trades.
  const holdings = [...mapKiteHoldings(rawHoldings).map((h) => ({ ...h, kind: "EQ" })), ...mf.map((h) => ({ ...h, kind: "MF" }))];
  await supabase.from("statement_holdings").delete().eq("source", "zerodha").eq("as_on", today);
  if (holdings.length) {
    const { error } = await supabase.from("statement_holdings").upsert(
      holdings.map((h) => ({
        user_id: auth.user.id,
        source: "zerodha",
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

  // Today's trades (Kite does not give older trades), skipping any already saved.
  const isinBySymbol = new Map(rawHoldings.filter((h) => h.tradingsymbol && h.isin).map((h) => [h.tradingsymbol!.toUpperCase(), h.isin!.toUpperCase()]));
  const mapped = mapKiteTrades(rawTrades, today, isinBySymbol);
  let added = 0;
  if (mapped.rows.length) {
    const { data: saved, error } = await supabase
      .from("trades")
      .select("broker,broker_trade_id,trade_date,symbol,isin,side,qty,price")
      .gte("trade_date", mapped.rows.reduce((m, r) => (r.date < m ? r.date : m), today));
    if (error) return back("error", { reason: error.message });
    const rows = markDuplicates(
      mapped.rows,
      (saved ?? []).map((t) => ({ broker: t.broker, tradeId: t.broker_trade_id, date: t.trade_date, symbol: t.symbol, isin: t.isin, side: t.side, qty: Number(t.qty), price: Number(t.price) })),
      "zerodha",
    ).filter((r) => !r.duplicate);
    if (rows.length) {
      const imp = await supabase
        .from("imports")
        .insert({ user_id: auth.user.id, source: "zerodha_api", file_name: "Zerodha (connected)", rows_imported: rows.length, rows_skipped: mapped.rows.length - rows.length })
        .select("id")
        .single();
      if (imp.error) return back("error", { reason: imp.error.message });
      const ins = await supabase
        .from("trades")
        .upsert(
          rows.map((r) => ({
            user_id: auth.user.id,
            broker: "zerodha",
            segment: r.segment,
            symbol: r.symbol,
            isin: r.isin,
            trade_date: r.date,
            side: r.side,
            qty: r.qty,
            price: r.price,
            broker_trade_id: r.tradeId,
            import_id: imp.data.id,
          })),
          { onConflict: "user_id,broker,broker_trade_id", ignoreDuplicates: true },
        )
        .select("id");
      if (ins.error) return back("error", { reason: ins.error.message });
      added = ins.data?.length ?? 0;
    }
  }
  await rememberOwner(supabase, auth.user.id, "zerodha", owner).catch(() => undefined);
  await supabase.from("audit_log").insert({ user_id: auth.user.id, action: "zerodha_import" });
  return back("done", { holdings: String(holdings.length), found: String(mapped.rows.length), added: String(added) });
}
