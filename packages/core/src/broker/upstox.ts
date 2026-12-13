import type { TradeRow } from "./tradebook";

/** One row from Upstox GET /v2/charges/historical-trades. */
export interface UpstoxTrade {
  exchange?: string;
  segment?: string;
  option_type?: string | null;
  quantity?: number | string;
  amount?: number | string;
  trade_id?: string;
  trade_date?: string;
  transaction_type?: string;
  scrip_name?: string;
  strike_price?: number | string | null;
  expiry?: string | null;
  price?: number | string;
  isin?: string | null;
  symbol?: string | null;
}

/** "2026-04-15", "15-04-2026" or "15/04/2026" to ISO. */
export function upstoxDate(s: string | undefined): string | null {
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : null;
}

/** Maps Upstox trades to the app's trade rows. Commodity and currency trades are skipped. */
export function mapUpstoxTrades(data: UpstoxTrade[]): { rows: TradeRow[]; skipped: number } {
  const rows: TradeRow[] = [];
  let skipped = 0;
  for (const t of data) {
    const seg = (t.segment ?? "").toUpperCase();
    const segment = seg === "EQ" ? "EQ" : seg === "FO" ? "FO" : seg === "MF" ? "MF" : null;
    const date = upstoxDate(t.trade_date);
    const side = (t.transaction_type ?? "").toUpperCase();
    const qty = Math.abs(Number(t.quantity));
    let price = Number(t.price);
    if (!(price > 0) && Number(t.amount) > 0 && qty > 0) price = Number(t.amount) / qty;
    if (!segment || !date || (side !== "BUY" && side !== "SELL") || !(qty > 0) || !(price > 0)) {
      skipped++;
      continue;
    }
    let symbol = (t.symbol || t.scrip_name || "").trim().toUpperCase();
    if (segment === "MF") symbol = (t.scrip_name || t.symbol || "").trim().toUpperCase();
    if (segment === "FO") {
      const extra = [upstoxDate(t.expiry ?? undefined) ?? t.expiry, t.strike_price ? String(Number(t.strike_price)) : null, t.option_type || "FUT"]
        .filter(Boolean)
        .join(" ");
      symbol = `${symbol} ${extra}`.toUpperCase();
    }
    if (!symbol) {
      skipped++;
      continue;
    }
    rows.push({
      date,
      symbol,
      isin: segment !== "FO" && t.isin ? t.isin.toUpperCase() : null,
      side: side as "BUY" | "SELL",
      qty,
      price: Math.round(price * 10000) / 10000,
      segment,
      tradeId: t.trade_id ? String(t.trade_id) : `u${date}${symbol}${side}${qty}${price}`,
    });
  }
  return { rows, skipped };
}

/** Financial-year windows (Upstox allows the last 3 financial years), oldest first, ending today. */
export function upstoxWindows(todayIso: string): { from: string; to: string }[] {
  const y = Number(todayIso.slice(0, 4));
  const fyStart = todayIso.slice(5) >= "04-01" ? y : y - 1;
  const out: { from: string; to: string }[] = [];
  for (let s = fyStart - 2; s <= fyStart; s++) {
    const to = `${s + 1}-03-31`;
    out.push({ from: `${s}-04-01`, to: to < todayIso ? to : todayIso });
  }
  return out;
}
