/**
 * Estimated trading charges for Indian brokers, used when the user has not entered the
 * exact totals from their broker's P&L report. Rates as of April 2026; all are estimates.
 */
export type ChargeBucket = "DELIVERY" | "INTRADAY" | "FUTURES" | "OPTIONS";

export interface ChargeTrade {
  symbol: string;
  date: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  segment: "EQ" | "FO" | "MF";
  broker: string;
}

export interface ChargeBreakup {
  brokerage: number;
  stt: number;
  exchange: number;
  sebi: number;
  stamp: number;
  gst: number;
  dp: number;
  total: number;
}

const RATES: Record<ChargeBucket, { sttBuy: number; sttSell: number; exchange: number; stampBuy: number }> = {
  DELIVERY: { sttBuy: 0.001, sttSell: 0.001, exchange: 0.0000297, stampBuy: 0.00015 },
  INTRADAY: { sttBuy: 0, sttSell: 0.00025, exchange: 0.0000297, stampBuy: 0.00003 },
  FUTURES: { sttBuy: 0, sttSell: 0.0005, exchange: 0.0000173, stampBuy: 0.00002 },
  OPTIONS: { sttBuy: 0, sttSell: 0.0015, exchange: 0.0003503, stampBuy: 0.00003 },
};
const SEBI = 0.000001; // ₹10 per crore
const GST = 0.18;
/** Depository charge per scrip per day on delivery sells, before GST. */
const DP_PER_SELL = 20;

/** Flat ₹20 per order, or 0.1% for delivery if lower (Groww style); minimum ₹5. */
function brokerage(bucket: ChargeBucket, value: number): number {
  if (bucket === "DELIVERY" || bucket === "INTRADAY") return Math.max(5, Math.min(20, value * 0.001));
  return 20;
}

export const isOption = (symbol: string) => /(\d+(CE|PE)\b|\b(CE|PE|CALL|PUT|OPT\w*)\b)/i.test(symbol);

const r2 = (n: number) => Math.round(n * 100) / 100;
const empty = (): ChargeBreakup => ({ brokerage: 0, stt: 0, exchange: 0, sebi: 0, stamp: 0, gst: 0, dp: 0, total: 0 });

/** Charges per bucket. Equity trades on a day with both a buy and a sell of the same share count as intraday. */
export function estimateCharges(trades: ChargeTrade[]): Record<ChargeBucket, ChargeBreakup> {
  const out: Record<ChargeBucket, ChargeBreakup> = { DELIVERY: empty(), INTRADAY: empty(), FUTURES: empty(), OPTIONS: empty() };
  const daySides = new Map<string, Set<string>>();
  for (const t of trades) {
    const k = `${t.symbol}|${t.date}`;
    const s = daySides.get(k) ?? new Set();
    s.add(t.side);
    daySides.set(k, s);
  }
  const dpDone = new Set<string>();
  for (const t of trades) {
    if (t.segment === "MF") continue;
    const bucket: ChargeBucket =
      t.segment === "FO" ? (isOption(t.symbol) ? "OPTIONS" : "FUTURES") : daySides.get(`${t.symbol}|${t.date}`)!.size === 2 ? "INTRADAY" : "DELIVERY";
    const v = t.qty * t.price;
    const r = RATES[bucket];
    const c = out[bucket];
    const b = brokerage(bucket, v);
    const ex = v * r.exchange;
    const sebi = v * SEBI;
    c.brokerage += b;
    c.stt += v * (t.side === "BUY" ? r.sttBuy : r.sttSell);
    c.exchange += ex;
    c.sebi += sebi;
    c.stamp += t.side === "BUY" ? v * r.stampBuy : 0;
    let dp = 0;
    if (bucket === "DELIVERY" && t.side === "SELL" && !dpDone.has(`${t.symbol}|${t.date}`)) {
      dpDone.add(`${t.symbol}|${t.date}`);
      dp = DP_PER_SELL;
    }
    c.dp += dp;
    c.gst += (b + ex + sebi + dp) * GST;
  }
  for (const c of Object.values(out)) {
    for (const k of ["brokerage", "stt", "exchange", "sebi", "stamp", "gst", "dp"] as const) c[k] = r2(c[k]);
    c.total = r2(c.brokerage + c.stt + c.exchange + c.sebi + c.stamp + c.gst + c.dp);
  }
  return out;
}

/**
 * What can be claimed against income.
 * Capital gains (delivery): everything except STT. Business (intraday, F&O): everything, STT included.
 */
export function deductibleCharges(c: ChargeBreakup, bucket: ChargeBucket): number {
  return r2(bucket === "DELIVERY" ? c.total - c.stt : c.total);
}
