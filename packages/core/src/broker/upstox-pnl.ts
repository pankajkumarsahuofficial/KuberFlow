import { upstoxDate } from "./upstox";

/** Upstox's trade-wise profit and loss report (GET /v2/trade/profit-loss/data), one row per matched buy and sell. */
export interface UpstoxPnlTrade {
  quantity?: number;
  isin?: string | null;
  scrip_name?: string;
  trade_type?: string;
  buy_date?: string;
  buy_average?: number;
  sell_date?: string;
  sell_average?: number;
  buy_amount?: number;
  sell_amount?: number;
}

export const PNL_SEGMENTS = ["EQ", "FO", "COM", "CD"] as const;
export type PnlSegment = (typeof PNL_SEGMENTS)[number];

export type PnlKind = "Short term" | "Long term" | "Intraday" | "F&O" | "Commodity" | "Currency" | "Check: date or cost missing";

export interface PnlRow {
  kind: PnlKind;
  scrip: string;
  isin: string;
  buyDate: string;
  sellDate: string;
  qty: number;
  buyAmount: number;
  sellAmount: number;
  gain: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const DERIVATIVES = { FO: "F&O", COM: "Commodity", CD: "Currency" } as const;

/** Listed shares are long term when held for more than 12 months. */
function equityKind(buy: string | null, sell: string | null, buyAmount: number): PnlKind {
  if (!buy || !sell || !(buyAmount > 0)) return "Check: date or cost missing";
  if (buy === sell) return "Intraday";
  return sell > `${Number(buy.slice(0, 4)) + 1}${buy.slice(4)}` ? "Long term" : "Short term";
}

export function mapUpstoxPnl(segment: PnlSegment, trades: UpstoxPnlTrade[]): PnlRow[] {
  return trades.map((t) => {
    const buy = upstoxDate(t.buy_date);
    const sell = upstoxDate(t.sell_date);
    const buyAmount = Number(t.buy_amount) || 0;
    const sellAmount = Number(t.sell_amount) || 0;
    return {
      kind: segment === "EQ" ? equityKind(buy, sell, buyAmount) : DERIVATIVES[segment],
      scrip: t.scrip_name ?? "",
      isin: t.isin ?? "",
      buyDate: buy ?? "",
      sellDate: sell ?? "",
      qty: Number(t.quantity) || 0,
      buyAmount: round2(buyAmount),
      sellAmount: round2(sellAmount),
      gain: round2(sellAmount - buyAmount),
    };
  });
}

export interface PnlTotal {
  kind: PnlKind;
  trades: number;
  buyAmount: number;
  sellAmount: number;
  gain: number;
}

export function pnlTotals(rows: PnlRow[]): PnlTotal[] {
  const out = new Map<PnlKind, PnlTotal>();
  for (const r of rows) {
    const t = out.get(r.kind) ?? { kind: r.kind, trades: 0, buyAmount: 0, sellAmount: 0, gain: 0 };
    t.trades++;
    t.buyAmount = round2(t.buyAmount + r.buyAmount);
    t.sellAmount = round2(t.sellAmount + r.sellAmount);
    t.gain = round2(t.gain + r.gain);
    out.set(r.kind, t);
  }
  return [...out.values()];
}

/** Financial years to ask Upstox for, from FY 2016-17 to this year. `code` is Upstox's own format, "2526". */
export function upstoxPnlYears(todayIso: string, first = 2016): { fy: string; code: string }[] {
  const y = Number(todayIso.slice(0, 4));
  const last = todayIso.slice(5) >= "04-01" ? y : y - 1;
  const two = (n: number) => String(n % 100).padStart(2, "0");
  return Array.from({ length: last - first + 1 }, (_, i) => first + i).map((s) => ({ fy: `${s}-${two(s + 1)}`, code: `${two(s)}${two(s + 1)}` }));
}

const TRADES_HEAD = ["Type", "Scrip", "ISIN", "Buy date", "Sell date", "Quantity", "Buy amount", "Sell amount", "Gain or loss"];

export const upstoxPnlFile = (fy: string) => `Upstox_Tax_PnL_FY${fy}.xlsx`;
export const isUpstoxPnlFile = (name: string) => /^Upstox_Tax_PnL_FY20\d\d-\d\d\.xlsx$/.test(name);

/** Cells of the yearly workbook. Charges are what Upstox reports for each segment, on buys and sells together. */
export function pnlSheets(fy: string, rows: PnlRow[], charges: Partial<Record<PnlSegment, number>>, fetchedOn: string) {
  return {
    Summary: [
      [`Upstox profit and loss, FY ${fy}`],
      [`From Upstox on ${fetchedOn}. Gains are before charges. Long term means held for more than 12 months.`],
      [],
      ["Type", "Trades", "Buy amount", "Sell amount", "Gain or loss"],
      ...pnlTotals(rows).map((t) => [t.kind, t.trades, t.buyAmount, t.sellAmount, t.gain]),
      [],
      ["Charges in this segment", "Amount"],
      ...PNL_SEGMENTS.filter((s) => charges[s] !== undefined).map((s) => [s, charges[s]!]),
    ] as (string | number)[][],
    Trades: [TRADES_HEAD, ...rows.map((r) => [r.kind, r.scrip, r.isin, r.buyDate, r.sellDate, r.qty, r.buyAmount, r.sellAmount, r.gain])] as (string | number)[][],
  };
}

/** Reads the Trades sheet of a workbook made by pnlSheets. */
export function readPnlTrades(cells: (string | number | null)[][]): PnlRow[] {
  if (TRADES_HEAD.some((h, i) => cells[0]?.[i] !== h)) return [];
  return cells.slice(1).map((c) => ({
    kind: c[0] as PnlKind,
    scrip: String(c[1] ?? ""),
    isin: String(c[2] ?? ""),
    buyDate: String(c[3] ?? ""),
    sellDate: String(c[4] ?? ""),
    qty: Number(c[5]),
    buyAmount: Number(c[6]),
    sellAmount: Number(c[7]),
    gain: Number(c[8]),
  }));
}
