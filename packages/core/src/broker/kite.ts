import type { Segment, TradeRow } from "./tradebook";

/** One row from Zerodha Kite Connect GET /trades (today's trades only). */
export interface KiteTrade {
  trade_id?: string | number;
  exchange?: string;
  tradingsymbol?: string;
  transaction_type?: string;
  quantity?: number | string;
  average_price?: number | string;
  fill_timestamp?: string | null;
  exchange_timestamp?: string | null;
}

/** One row from Kite Connect GET /portfolio/holdings. */
export interface KiteHolding {
  tradingsymbol?: string;
  exchange?: string;
  isin?: string;
  quantity?: number | string;
  t1_quantity?: number | string;
  average_price?: number | string;
  last_price?: number | string;
  close_price?: number | string;
}

const segmentOf = (exchange: string | undefined): Segment | null => {
  const e = (exchange ?? "").toUpperCase();
  if (e === "NSE" || e === "BSE") return "EQ";
  if (e === "NFO" || e === "BFO") return "FO";
  return null; // commodity and currency are not tracked
};

/**
 * Maps Kite trades to the app's trade rows. `isinBySymbol` (from holdings) fills the ISIN for shares,
 * so these match trades imported from the Zerodha tradebook file.
 */
export function mapKiteTrades(data: KiteTrade[], todayIso: string, isinBySymbol: Map<string, string> = new Map()): { rows: TradeRow[]; skipped: number } {
  const rows: TradeRow[] = [];
  let skipped = 0;
  for (const t of data) {
    const segment = segmentOf(t.exchange);
    const side = (t.transaction_type ?? "").toUpperCase();
    const qty = Math.abs(Number(t.quantity));
    const price = Number(t.average_price);
    const symbol = (t.tradingsymbol ?? "").trim().toUpperCase();
    const ts = t.fill_timestamp || t.exchange_timestamp || "";
    const date = /^\d{4}-\d{2}-\d{2}/.test(ts) ? ts.slice(0, 10) : todayIso;
    if (!segment || !symbol || (side !== "BUY" && side !== "SELL") || !(qty > 0) || !(price > 0)) {
      skipped++;
      continue;
    }
    rows.push({
      date,
      symbol,
      isin: segment === "EQ" ? (isinBySymbol.get(symbol) ?? null) : null,
      side: side as "BUY" | "SELL",
      qty,
      price: Math.round(price * 10000) / 10000,
      segment,
      tradeId: t.trade_id != null && String(t.trade_id) ? String(t.trade_id) : `z${date}${symbol}${side}${qty}${price}`,
    });
  }
  return { rows, skipped };
}

export interface BrokerHolding {
  isin: string;
  name: string;
  qty: number;
  price: number;
  valuePaise: number;
}

/** Maps Kite holdings (including T1 shares not yet in demat) to holding rows, adding up the same ISIN. */
export function mapKiteHoldings(data: KiteHolding[]): BrokerHolding[] {
  const by = new Map<string, BrokerHolding>();
  for (const h of data) {
    const isin = (h.isin ?? "").trim().toUpperCase();
    const qty = Number(h.quantity ?? 0) + Number(h.t1_quantity ?? 0);
    if (!isin || !(qty > 0)) continue;
    const price = Number(h.last_price) > 0 ? Number(h.last_price) : Number(h.close_price) > 0 ? Number(h.close_price) : Number(h.average_price) || 0;
    const prev = by.get(isin);
    const totalQty = (prev?.qty ?? 0) + qty;
    by.set(isin, {
      isin,
      name: (h.tradingsymbol ?? isin).toUpperCase(),
      qty: totalQty,
      price: Math.round(price * 10000) / 10000,
      valuePaise: Math.round(totalQty * price * 100),
    });
  }
  return [...by.values()];
}

/** One row from Groww Trade API GET /v1/holdings/user. */
export interface GrowwHolding {
  isin?: string;
  trading_symbol?: string;
  quantity?: number | string;
  average_price?: number | string;
}

/** Maps Groww holdings to holding rows, valued at the average buy price (Groww's holdings call has no live price). */
export function mapGrowwHoldings(data: GrowwHolding[]): BrokerHolding[] {
  return mapKiteHoldings(
    data.map((h) => ({ isin: h.isin, tradingsymbol: h.trading_symbol, quantity: h.quantity, average_price: h.average_price })),
  );
}

/** One mutual fund row from Kite GET /mf/holdings or Upstox GET /v2/mf/holdings. */
export interface BrokerMfHolding {
  /** Kite: the fund ISIN. */
  tradingsymbol?: string;
  /** Upstox: the fund ISIN (sometimes prefixed like "MF|INF..."). */
  instrument_key?: string;
  fund?: string;
  quantity?: number | string;
  last_price?: number | string;
  average_price?: number | string;
}

/** Maps broker mutual fund holdings (units × last NAV). Rows without an ISIN or units are skipped. */
export function mapMfHoldings(data: BrokerMfHolding[]): BrokerHolding[] {
  const by = new Map<string, BrokerHolding>();
  for (const h of data) {
    const raw = (h.tradingsymbol || h.instrument_key || "").trim().toUpperCase();
    const isin = raw.includes("|") ? raw.split("|").pop()! : raw;
    const qty = Number(h.quantity ?? 0);
    if (!/^IN[A-Z0-9]{10}$/.test(isin) || !(qty > 0)) continue;
    const nav = Number(h.last_price) > 0 ? Number(h.last_price) : Number(h.average_price) || 0;
    const totalQty = (by.get(isin)?.qty ?? 0) + qty;
    by.set(isin, {
      isin,
      name: (h.fund ?? isin).trim(),
      qty: Math.round(totalQty * 1000) / 1000,
      price: Math.round(nav * 10000) / 10000,
      valuePaise: Math.round(totalQty * nav * 100),
    });
  }
  return [...by.values()];
}
