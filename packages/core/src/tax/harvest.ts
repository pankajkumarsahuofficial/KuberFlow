import { isLongTerm, type OpenLot } from "../gains/fifo";
import { EQUITY_GAINS } from "./rules-2026-27";
import { computeTax, type TaxInput } from "./compute";
import type { Regime } from "./rules-2026-27";

/**
 * Tax harvesting what-if numbers. This is information, not advice: it only shows
 * how this year's tax would change if a holding were sold today at the given price.
 */
export interface HoldingView {
  symbol: string;
  qty: number;
  cost: number;
  value: number;
  /** Unrealised result of lots held 12 months or less / more than 12 months. */
  shortTerm: number;
  longTerm: number;
}

export interface LossIdea {
  symbol: string;
  qty: number;
  loss: number;
  /** Tax this year goes down by this much if the whole holding is sold today. */
  taxSaved: number;
}

export interface GainIdea {
  symbol: string;
  /** Shares to sell (oldest first) to book long-term gain without tax. */
  qty: number;
  gain: number;
}

export interface HarvestReport {
  holdings: HoldingView[];
  losses: LossIdea[];
  /** LTCG exemption left this year (₹1.25L minus long-term gains already booked). */
  exemptionLeft: number;
  gains: GainIdea[];
  baseTax: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** FIFO matters: a sale always takes the oldest lots first, so harvesting works on that order. */
export function harvest(
  lots: OpenLot[],
  prices: Record<string, number>,
  today: string,
  base: TaxInput,
  regime: Regime,
): HarvestReport {
  const bySymbol = new Map<string, OpenLot[]>();
  for (const l of [...lots].sort((a, b) => a.buyDate.localeCompare(b.buyDate))) {
    const g = bySymbol.get(l.symbol) ?? [];
    g.push(l);
    bySymbol.set(l.symbol, g);
  }
  const baseTax = computeTax(base, regime).totalTax;
  const holdings: HoldingView[] = [];
  const losses: LossIdea[] = [];
  const gains: GainIdea[] = [];
  const bookedLt = Math.max(0, base.ltcgEquity ?? 0);
  let exemptionLeft = Math.max(0, EQUITY_GAINS.ltcgExemption - bookedLt);
  const exemptionStart = exemptionLeft;

  for (const [symbol, ls] of bySymbol) {
    const price = prices[symbol];
    if (!(price && price > 0)) continue;
    let st = 0;
    let lt = 0;
    let qty = 0;
    let cost = 0;
    for (const l of ls) {
      const g = l.qty * (price - l.price);
      if (isLongTerm(l.buyDate, today)) lt += g;
      else st += g;
      qty += l.qty;
      cost += l.qty * l.price;
    }
    holdings.push({ symbol, qty, cost: r2(cost), value: r2(qty * price), shortTerm: r2(st), longTerm: r2(lt) });

    if (st + lt < 0) {
      const what: TaxInput = { ...base, stcgEquity: (base.stcgEquity ?? 0) + st, ltcgEquity: (base.ltcgEquity ?? 0) + lt };
      const saved = baseTax - computeTax(what, regime).totalTax;
      losses.push({ symbol, qty, loss: r2(st + lt), taxSaved: Math.max(0, Math.round(saved)) });
    }

    // Gain harvesting: sell oldest long-term lots while gains fit in the exemption left.
    if (exemptionLeft > 0) {
      let q = 0;
      let g = 0;
      for (const l of ls) {
        if (!isLongTerm(l.buyDate, today)) break;
        const per = price - l.price;
        if (per <= 0) {
          q += l.qty; // FIFO sells these first anyway; a loss here only adds room.
          g += l.qty * per;
          continue;
        }
        const fit = Math.floor((exemptionLeft - g) / per);
        const take = Math.min(l.qty, Math.max(0, fit));
        q += take;
        g += take * per;
        if (take < l.qty) break;
      }
      if (q > 0 && g > 0) {
        gains.push({ symbol, qty: q, gain: r2(g) });
        exemptionLeft -= g;
      }
    }
  }
  losses.sort((a, b) => b.taxSaved - a.taxSaved || a.loss - b.loss);
  return { holdings, losses, exemptionLeft: r2(exemptionStart), gains, baseTax };
}
