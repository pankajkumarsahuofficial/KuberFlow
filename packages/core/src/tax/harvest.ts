import { isLongTerm, type OpenLot } from "../gains/fifo";
import type { OtherFund } from "../gains/other-funds";
import { compareRegimes, type TaxInput, type TaxResult } from "./compute";
import { EQUITY_GAINS, RULES } from "./rules-2026-27";

/**
 * Tax harvesting what-if numbers. This is information, not advice: it only shows
 * how this year's tax would change if holdings were sold today at the given prices.
 */
export interface HoldingView {
  symbol: string;
  qty: number;
  cost: number;
  value: number;
  /** Unrealised result of the lots that are short term / long term today. */
  shortTerm: number;
  longTerm: number;
  /** Taxed like Indian shares (111A / 112A), or like gold, silver, overseas funds and bonds. */
  equity: boolean;
  /** Units that cannot be sold yet (ELSS, 3 years). */
  lockedQty: number;
}

export interface LossIdea {
  symbol: string;
  /** Units to sell, oldest first. */
  qty: number;
  shortTerm: number;
  longTerm: number;
  /** This year's tax goes down by this much, after the ideas listed before it. */
  taxSaved: number;
}

export interface GainIdea {
  symbol: string;
  /** Units to sell (oldest first) to book long-term gain without any extra tax. */
  qty: number;
  gain: number;
}

export interface WaitIdea {
  symbol: string;
  qty: number;
  gain: number;
  /** First day on which a sale is long term, for the first and the last of these units. */
  from: string;
  until: string;
}

export interface HarvestReport {
  holdings: HoldingView[];
  /** Sales that lower this year's tax, best first. Savings add up: each one assumes the earlier ones are done. */
  losses: LossIdea[];
  /** Holdings in loss that would lower this year's tax by little or nothing. */
  otherLosses: { symbol: string; loss: number }[];
  /** Tax-free long-term limit left this year. */
  exemptionLeft: number;
  gains: GainIdea[];
  /** Gains that turn long term within the next 90 days and would then cost less tax. */
  wait: WaitIdea[];
  baseTax: number;
  taxAfterLosses: number;
}

export interface HarvestOptions {
  /** Gold, silver, overseas funds and bonds have their own holding period and rates. */
  kindOf?: (symbol: string) => OtherFund | null;
  /** ELSS units are locked for 3 years from each purchase. */
  isElss?: (symbol: string) => boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Units keep three decimals, as mutual funds do. */
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const ELSS_MONTHS = 36;
const WAIT_DAYS = 90;
/** Smaller ideas are left out: brokerage and DP charges would eat them. Rupees. */
const MIN_SAVING = 100;
const MIN_GAIN = 1000;

/** Tax-saver funds, by name. Older names of such funds do not contain "ELSS". */
export const isElssName = (name: string) => /\belss\b|tax[ -]?(saver|saving|relief|shield|advantage|gain)|long term equity fund/i.test(name);

/** The day after `buyDate` + `months` months, the first day a sale is long term. */
function longTermFrom(buyDate: string, months: number): string {
  const [y, m, d] = buyDate.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last) + 1)).toISOString().slice(0, 10);
}

const best = (i: TaxInput): TaxResult => {
  const c = compareRegimes(i);
  return c[c.better];
};

interface Sale {
  qty: number;
  st: number;
  lt: number;
}

const withSale = (i: TaxInput, s: Sale, equity: boolean): TaxInput =>
  equity
    ? { ...i, stcgEquity: (i.stcgEquity ?? 0) + s.st, ltcgEquity: (i.ltcgEquity ?? 0) + s.lt }
    : { ...i, stcgOther: (i.stcgOther ?? 0) + s.st, ltcgOther: (i.ltcgOther ?? 0) + s.lt };

/** FIFO matters: a sale always takes the oldest lots first, so every idea is a run of lots from the oldest. */
export function harvest(lots: OpenLot[], prices: Record<string, number>, today: string, base: TaxInput, options: HarvestOptions = {}): HarvestReport {
  const bySymbol = new Map<string, OpenLot[]>();
  for (const l of [...lots].sort((a, b) => a.buyDate.localeCompare(b.buyDate))) {
    const g = bySymbol.get(l.symbol) ?? [];
    g.push(l);
    bySymbol.set(l.symbol, g);
  }

  const now = best(base);
  const holdings: HoldingView[] = [];
  const wait: WaitIdea[] = [];
  /** Lots that may be sold today, oldest first, with their result per unit. */
  const open: { symbol: string; equity: boolean; lots: { qty: number; per: number; long: boolean }[] }[] = [];
  const horizon = new Date(`${today}T00:00:00Z`);
  horizon.setUTCDate(horizon.getUTCDate() + WAIT_DAYS);
  const waitUntil = horizon.toISOString().slice(0, 10);

  for (const [symbol, ls] of bySymbol) {
    const price = prices[symbol];
    if (!(price && price > 0)) continue;
    const kind = options.kindOf?.(symbol) ?? null;
    const months = kind === "fund" ? 24 : EQUITY_GAINS.longTermMonths;
    const elss = options.isElss?.(symbol) ?? false;
    const h: HoldingView = { symbol, qty: 0, cost: 0, value: 0, shortTerm: 0, longTerm: 0, equity: !kind, lockedQty: 0 };
    const sellable: (typeof open)[number]["lots"] = [];
    const soon: WaitIdea = { symbol, qty: 0, gain: 0, from: "", until: "" };
    for (const l of ls) {
      const long = isLongTerm(l.buyDate, today, months);
      const per = price - l.price;
      h.qty += l.qty;
      h.cost += l.qty * l.price;
      if (long) h.longTerm += l.qty * per;
      else h.shortTerm += l.qty * per;
      if (elss && !isLongTerm(l.buyDate, today, ELSS_MONTHS)) {
        h.lockedQty += l.qty;
        continue;
      }
      sellable.push({ qty: l.qty, per, long });
      const from = longTermFrom(l.buyDate, months);
      if (!long && per > 0 && from <= waitUntil) {
        soon.qty = r3(soon.qty + l.qty);
        soon.gain = r2(soon.gain + l.qty * per);
        soon.from ||= from;
        soon.until = from;
      }
    }
    holdings.push({ ...h, qty: r3(h.qty), cost: r2(h.cost), value: r2(h.qty * price), shortTerm: r2(h.shortTerm), longTerm: r2(h.longTerm), lockedQty: r3(h.lockedQty) });
    // Under the 12 lakh limit a slab-rate gain can be tax free while a long-term one is not, so check both.
    const taxAs = (st: number, lt: number) => best(withSale(base, { qty: soon.qty, st, lt }, !kind)).totalTax;
    if (soon.gain >= MIN_GAIN && taxAs(soon.gain, 0) > taxAs(0, soon.gain)) wait.push(soon);
    if (sellable.length) open.push({ symbol, equity: !kind, lots: sellable });
  }

  // 1. Losses: take the sale that lowers the tax most, then look again with that sale done.
  const losses: LossIdea[] = [];
  let input = base;
  let tax = now.totalTax;
  const left = new Set(open);
  for (;;) {
    let pick: { o: (typeof open)[number]; sale: Sale; saved: number } | null = null;
    for (const o of left) {
      const sale: Sale = { qty: 0, st: 0, lt: 0 };
      for (const l of o.lots) {
        sale.qty += l.qty;
        if (l.long) sale.lt += l.qty * l.per;
        else sale.st += l.qty * l.per;
        if (sale.st + sale.lt >= 0) continue;
        const saved = tax - best(withSale(input, sale, o.equity)).totalTax;
        if (saved > (pick?.saved ?? 0)) pick = { o, sale: { ...sale }, saved };
      }
    }
    if (!pick || pick.saved < MIN_SAVING) break;
    left.delete(pick.o);
    input = withSale(input, pick.sale, pick.o.equity);
    tax -= pick.saved;
    losses.push({ symbol: pick.o.symbol, qty: r3(pick.sale.qty), shortTerm: r2(pick.sale.st), longTerm: r2(pick.sale.lt), taxSaved: pick.saved });
  }
  const otherLosses = [...left]
    .map((o) => ({ symbol: o.symbol, loss: r2(o.lots.reduce((n, l) => n + l.qty * l.per, 0)) }))
    .filter((o) => o.loss < 0)
    .sort((a, b) => a.loss - b.loss);

  // 2. Tax-free gains: sell the oldest long-term units for as long as this year's tax stays the same and no
  //    loss that could be carried forward is used up. This also stops at the 12 lakh rebate limit.
  const gains: GainIdea[] = [];
  let withGains = base;
  const limit = RULES.new.rebateIncomeLimit;
  const underLimit = now.regime === "new" && now.rebateIncome <= limit;
  const free = (i: TaxInput) => {
    const t = best(i);
    // Marginal relief could keep the tax the same a little above the limit too, but that reading is disputed.
    if (underLimit && t.rebateIncome > limit) return false;
    return t.totalTax <= now.totalTax && t.carryForward.stcl >= now.carryForward.stcl && t.carryForward.ltcl >= now.carryForward.ltcl;
  };
  // Biggest gains first, so that the limit is used with few sales.
  const longGain = (o: (typeof open)[number]) => o.lots.reduce((n, l) => n + (l.long ? l.qty * l.per : 0), 0);
  for (const o of open.filter((o) => o.equity).sort((a, b) => longGain(b) - longGain(a))) {
    const sale: Sale = { qty: 0, st: 0, lt: 0 };
    for (const l of o.lots) {
      if (!l.long) break;
      const upTo = (q: number): Sale => ({ qty: sale.qty + q, st: 0, lt: sale.lt + q * l.per });
      let take = l.qty;
      if (l.per > 0 && !free(withSale(withGains, upTo(l.qty), true))) {
        let lo = 0;
        let hi = Math.floor(l.qty);
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (free(withSale(withGains, upTo(mid), true))) lo = mid;
          else hi = mid - 1;
        }
        take = lo;
      }
      Object.assign(sale, upTo(take));
      if (take < l.qty) break;
    }
    if (sale.lt >= MIN_GAIN) {
      gains.push({ symbol: o.symbol, qty: r3(sale.qty), gain: r2(sale.lt) });
      withGains = withSale(withGains, sale, true);
    }
  }

  return {
    holdings,
    losses,
    otherLosses,
    exemptionLeft: exemptionLeft(base),
    gains,
    wait: wait.sort((a, b) => a.from.localeCompare(b.from)),
    baseTax: now.totalTax,
    taxAfterLosses: tax,
  };
}

/** What is left of the 1.25 lakh after this year's losses have been set off. */
export function exemptionLeft(i: TaxInput): number {
  const without = compareRegimes({ ...i, ltcgEquity: 0 });
  const t = compareRegimes(i);
  const used = t[t.better].rebateIncome - without[t.better].rebateIncome;
  return r2(Math.min(EQUITY_GAINS.ltcgExemption, Math.max(0, EQUITY_GAINS.ltcgExemption - used)));
}
