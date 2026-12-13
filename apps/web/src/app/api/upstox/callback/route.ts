import { mapUpstoxTrades, markDuplicates, upstoxWindows, type UpstoxTrade } from "@kuberflow/core";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { STATE_COOKIE, upstoxConfig, upstoxRedirect } from "@/lib/upstox";

export const maxDuration = 60;

/**
 * Upstox sends the user back here after they log in on Upstox. We swap the one-time code for an access token,
 * read the trade history once, save the trades, and drop the token. The token is never stored.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const origin = url.origin;
  const back = (status: string, extra: Record<string, string> = {}) => {
    const u = new URL("/app/portfolio/import", origin);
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

  const all: UpstoxTrade[] = [];
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  try {
    for (const w of upstoxWindows(today)) {
      for (let page = 1; page <= 50; page++) {
        const q = new URLSearchParams({ start_date: w.from, end_date: w.to, page_number: String(page), page_size: "1000" });
        const r = await fetch(`https://api.upstox.com/v2/charges/historical-trades?${q}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          cache: "no-store",
        });
        if (!r.ok) throw new Error(`trades ${r.status}`);
        const body = (await r.json()) as { data?: UpstoxTrade[] };
        const data = body.data ?? [];
        all.push(...data);
        if (data.length < 1000) break;
      }
    }
  } catch (e) {
    return back("error", { reason: (e as Error).message });
  }

  const mapped = mapUpstoxTrades(all);
  // Skip trades already saved from a file import or an earlier connection.
  const saved: { broker: string; broker_trade_id: string | null; trade_date: string; symbol: string; isin: string | null; side: string; qty: number; price: number }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("trades")
      .select("broker,broker_trade_id,trade_date,symbol,isin,side,qty,price")
      .range(from, from + 999);
    if (error) return back("error", { reason: error.message });
    saved.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const rows = markDuplicates(
    mapped.rows,
    saved.map((t) => ({ broker: t.broker, tradeId: t.broker_trade_id, date: t.trade_date, symbol: t.symbol, isin: t.isin, side: t.side, qty: Number(t.qty), price: Number(t.price) })),
    "upstox",
  ).filter((r) => !r.duplicate);
  const skipped = mapped.skipped + (mapped.rows.length - rows.length);
  const imp = await supabase
    .from("imports")
    .insert({ user_id: auth.user.id, source: "upstox_api", file_name: "Upstox (connected)", rows_imported: rows.length, rows_skipped: skipped })
    .select("id")
    .single();
  if (imp.error) return back("error", { reason: imp.error.message });
  let added = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await supabase
      .from("trades")
      .upsert(
        rows.slice(i, i + 500).map((r) => ({
          user_id: auth.user.id,
          broker: "upstox",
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
    if (error) return back("error", { reason: error.message });
    added += data?.length ?? 0;
  }
  await supabase.from("audit_log").insert({ user_id: auth.user.id, action: "upstox_import" });
  return back("done", { found: String(mapped.rows.length), added: String(added) });
}
