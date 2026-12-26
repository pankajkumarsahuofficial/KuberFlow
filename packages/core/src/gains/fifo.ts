import { EQUITY_GAINS } from "../tax/rules-2026-27";

/** One executed equity trade, as read from a broker tradebook. Dates are ISO "YYYY-MM-DD". */
export interface Trade {
  symbol: string;
  date: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  /** Fund units ordered from the fund house: there is no intraday trading in them. */
  fund?: boolean;
}

export type GainBucket = "INTRADAY" | "STCG" | "LTCG";

export interface RealisedGain {
  symbol: string;
  bucket: GainBucket;
  buyDate: string;
  sellDate: string;
  qty: number;
  buyValue: number;
  sellValue: number;
  gain: number;
}

export interface OpenLot {
  symbol: string;
  buyDate: string;
  qty: number;
  price: number;
}

export interface GainsReport {
  realised: RealisedGain[];
  open: OpenLot[];
  totals: Record<GainBucket, number>;
  /** Sells with no matching buy (e.g. shares bought before the imported period). */
  unmatchedSells: Trade[];
}

/** True when held for more than the given months, 12 for shares (sell date after buy date + 12 months). */
export function isLongTerm(buyDate: string, sellDate: string, months = EQUITY_GAINS.longTermMonths): boolean {
  const [y, m, d] = buyDate.split("-").map(Number) as [number, number, number];
  const ty = y + Math.floor((m - 1 + months) / 12);
  const tm = ((m - 1 + months) % 12) + 1;
  const limit = `${ty}-${String(tm).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return sellDate > limit;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Splits a tradebook into intraday, STCG and LTCG.
 * Rule: for each symbol and day, buys and sells on the same day are first paired
 * as intraday (speculative). What is left goes through FIFO for delivery trades,
 * as Indian demat holdings are matched first-in-first-out.
 * Fund units skip the first step: a redemption and an instalment on one day are two separate orders.
 */
export function computeGains(trades: Trade[]): GainsReport {
  const realised: RealisedGain[] = [];
  const unmatchedSells: Trade[] = [];
  const lots = new Map<string, OpenLot[]>();

  // Group by symbol + date, keep the order of days.
  const groups = new Map<string, Trade[]>();
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  for (const t of sorted) {
    const key = `${t.symbol}|${t.date}`;
    const g = groups.get(key);
    if (g) g.push(t);
    else groups.set(key, [t]);
  }

  for (const group of groups.values()) {
    const first = group[0]!;
    const { symbol, date } = first;
    const buys = group.filter((t) => t.side === "BUY");
    const sells = group.filter((t) => t.side === "SELL");
    const buyQty = buys.reduce((s, t) => s + t.qty, 0);
    const sellQty = sells.reduce((s, t) => s + t.qty, 0);
    const avgBuy = buyQty ? buys.reduce((s, t) => s + t.qty * t.price, 0) / buyQty : 0;
    const avgSell = sellQty ? sells.reduce((s, t) => s + t.qty * t.price, 0) / sellQty : 0;

    const intradayQty = first.fund ? 0 : Math.min(buyQty, sellQty);
    if (intradayQty > 0) {
      realised.push({
        symbol,
        bucket: "INTRADAY",
        buyDate: date,
        sellDate: date,
        qty: intradayQty,
        buyValue: r2(intradayQty * avgBuy),
        sellValue: r2(intradayQty * avgSell),
        gain: r2(intradayQty * (avgSell - avgBuy)),
      });
    }

    const openLots = lots.get(symbol) ?? [];
    lots.set(symbol, openLots);

    const netBuy = buyQty - intradayQty;
    // Units bought the same day are the last to go.
    if (first.fund && netBuy > 0) openLots.push({ symbol, buyDate: date, qty: netBuy, price: avgBuy });

    // Delivery sells first use older lots (FIFO); same-day net buys are added after.
    let toSell = sellQty - intradayQty;
    while (toSell > 0 && openLots.length > 0) {
      const lot = openLots[0]!;
      const q = Math.min(lot.qty, toSell);
      realised.push({
        symbol,
        bucket: isLongTerm(lot.buyDate, date) ? "LTCG" : "STCG",
        buyDate: lot.buyDate,
        sellDate: date,
        qty: q,
        buyValue: r2(q * lot.price),
        sellValue: r2(q * avgSell),
        gain: r2(q * (avgSell - lot.price)),
      });
      lot.qty -= q;
      toSell -= q;
      if (lot.qty === 0) openLots.shift();
    }
    // Fund reports round units, so a last few thousandths of a unit is not a missing purchase.
    if (toSell > 0.02) {
      unmatchedSells.push({ symbol, date, side: "SELL", qty: toSell, price: avgSell });
    }

    if (!first.fund && netBuy > 0) openLots.push({ symbol, buyDate: date, qty: netBuy, price: avgBuy });
  }

  const totals: Record<GainBucket, number> = { INTRADAY: 0, STCG: 0, LTCG: 0 };
  for (const g of realised) totals[g.bucket] = r2(totals[g.bucket] + g.gain);

  return {
    realised,
    open: [...lots.values()].flat(),
    totals,
    unmatchedSells,
  };
}
