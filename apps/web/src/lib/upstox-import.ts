import { mapKiteHoldings, mapMfHoldings, mapUpstoxTrades, markDuplicates, upstoxWindows, type BrokerMfHolding, type KiteHolding, type UpstoxTrade } from "@kuberflow/core";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Upstox's own error text, e.g. "Invalid token used to access API (UDAPI100050)". */
async function why(r: Response): Promise<string> {
  try {
    const e = ((await r.json()) as { errors?: { message?: string; errorCode?: string }[] }).errors?.[0];
    return e?.message ? `${e.message}${e.errorCode ? ` (${e.errorCode})` : ""}` : `${r.status}`;
  } catch {
    return `${r.status}`;
  }
}

/**
 * Used by the server routes and, with the user's own IP, from the browser ("Fetch from this device").
 * Reads up to 3 financial years of Upstox trades with an access token (from the login flow or a
 * read-only Analytics Token), skips any already saved, and saves the rest.
 */
export async function importUpstoxTrades(
  supabase: SupabaseClient,
  userId: string,
  token: string,
  label: string,
): Promise<{ found: number; added: number }> {
  const all: UpstoxTrade[] = [];
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  for (const w of upstoxWindows(today)) {
    for (let page = 1; page <= 50; page++) {
      const q = new URLSearchParams({ start_date: w.from, end_date: w.to, page_number: String(page), page_size: "1000" });
      const r = await fetch(`https://api.upstox.com/v2/charges/historical-trades?${q}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        cache: "no-store",
      });
      if (!r.ok) throw new Error(`Upstox said: ${await why(r)}`);
      const body = (await r.json()) as { data?: UpstoxTrade[] };
      const data = body.data ?? [];
      all.push(...data);
      if (data.length < 1000) break;
    }
  }

  const mapped = mapUpstoxTrades(all);
  // Skip trades already saved from a file import or an earlier connection.
  const saved: { broker: string; broker_trade_id: string | null; trade_date: string; symbol: string; isin: string | null; side: string; qty: number; price: number }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("trades")
      .select("broker,broker_trade_id,trade_date,symbol,isin,side,qty,price")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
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
    .insert({ user_id: userId, source: "upstox_api", file_name: label, rows_imported: rows.length, rows_skipped: skipped })
    .select("id")
    .single();
  if (imp.error) throw new Error(imp.error.message);
  let added = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await supabase
      .from("trades")
      .upsert(
        rows.slice(i, i + 500).map((r) => ({
          user_id: userId,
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
    if (error) throw new Error(error.message);
    added += data?.length ?? 0;
  }
  await supabase.from("audit_log").insert({ user_id: userId, action: "upstox_import" });
  return { found: mapped.rows.length, added };
}

/**
 * Saves today's Upstox share and mutual fund holdings (shown on Portfolio). Returns how many, or an
 * error message when Upstox refuses (for example an Analytics Token without a whitelisted IP).
 */
export async function importUpstoxHoldings(supabase: SupabaseClient, userId: string, token: string): Promise<{ count: number } | { error: string }> {
  const get = (path: string) =>
    fetch(`https://api.upstox.com/v2${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" });
  const hRes = await get("/portfolio/long-term-holdings");
  if (!hRes.ok) return { error: `Upstox said: ${await why(hRes)}` };
  const shares = mapKiteHoldings(((await hRes.json()) as { data?: KiteHolding[] }).data ?? []);
  const mfRes = await get("/mf/holdings").catch(() => null);
  const mf = mfRes?.ok ? mapMfHoldings(((await mfRes.json()) as { data?: BrokerMfHolding[] }).data ?? []) : [];
  const rows = [...shares.map((h) => ({ ...h, kind: "EQ" })), ...mf.map((h) => ({ ...h, kind: "MF" }))];
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  await supabase.from("statement_holdings").delete().eq("source", "upstox").eq("as_on", today);
  if (rows.length) {
    const { error } = await supabase.from("statement_holdings").upsert(
      rows.map((h) => ({ user_id: userId, source: "upstox", as_on: today, isin: h.isin, name: h.name, kind: h.kind, qty: h.qty, price: h.price, value_paise: h.valuePaise })),
      { onConflict: "user_id,source,as_on,isin" },
    );
    if (error) return { error: error.message };
  }
  return { count: rows.length };
}
