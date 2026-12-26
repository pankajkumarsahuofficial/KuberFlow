import type { RealisedGain } from "../gains/fifo";
import { EQUITY_GAINS } from "./rules-2026-27";

/** Helps prepare an Indian income tax return from app data. It does not file anything. */
export type ItrForm = "ITR-1" | "ITR-2" | "ITR-3" | "ITR-4";

export interface ItrFacts {
  totalIncome: number;
  stcg: number;
  ltcg: number;
  /** Any gain or loss on gold, silver or overseas funds. */
  hasOtherGains?: boolean;
  intraday: number;
  fno: number;
  /** Any F&O or intraday trade at all, even with zero net result. */
  hasBusinessTrades: boolean;
  /** Losses brought forward from earlier years or carried to next years. */
  hasCarryForward: boolean;
  /** Presumptive business or professional income (sec 44AD / 44ADA). */
  presumptive?: number;
}

export interface ItrChoice {
  form: ItrForm;
  why: string;
  dueDate: string;
}

/**
 * ITR-1: salary/pension, one house, other sources, income up to 50L, LTCG 112A up to 1.25L, no STCG, no loss to carry.
 * ITR-2: adds capital gains of any size, but no business income.
 * ITR-3: needed for F&O and intraday (business income), or presumptive income together with capital gains.
 * ITR-4: presumptive business or profession (44AD / 44ADA) with salary, one house, other sources, LTCG 112A up to 1.25L.
 */
export function chooseItr(f: ItrFacts, taxYearStart: number): ItrChoice {
  const july = `31 July ${taxYearStart + 1}`;
  if (f.hasBusinessTrades || f.intraday !== 0 || f.fno !== 0) {
    return {
      form: "ITR-3",
      why: "F&O and intraday trading count as business income, so you need ITR-3.",
      dueDate: `31 August ${taxYearStart + 1}`,
    };
  }
  const complex =
    f.stcg !== 0 ||
    f.hasOtherGains === true ||
    f.ltcg > EQUITY_GAINS.ltcgExemption ||
    f.ltcg < 0 ||
    f.hasCarryForward ||
    f.totalIncome > 5_000_000;
  if ((f.presumptive ?? 0) > 0) {
    if (complex)
      return {
        form: "ITR-3",
        why: "You have business or professional income together with capital gains, a loss or income above ₹50 lakh, so you need ITR-3.",
        dueDate: `31 August ${taxYearStart + 1}`,
      };
    return {
      form: "ITR-4",
      why: "You have presumptive business or professional income (sections 44AD / 44ADA), so you can use ITR-4 (Sugam).",
      dueDate: `31 August ${taxYearStart + 1}`,
    };
  }
  if (complex) {
    return {
      form: "ITR-2",
      why: "You have STCG or a capital loss, LTCG above ₹1.25 lakh, or income above ₹50 lakh, so you need ITR-2.",
      dueDate: july,
    };
  }
  return {
    form: "ITR-1",
    why: "You have only salary, interest or dividend, and LTCG up to ₹1.25 lakh, so you can use the simplest form, ITR-1 (Sahaj).",
    dueDate: july,
  };
}

/** Quarter windows the return asks for (dividend in Schedule OS, 111A/112A gains in Schedule CG). */
export const ITR_QUARTERS = [
  "Upto 15 Jun",
  "16 Jun - 15 Sep",
  "16 Sep - 15 Dec",
  "16 Dec - 15 Mar",
  "16 Mar - 31 Mar",
] as const;

export function quarterIndex(iso: string): number {
  const md = iso.slice(5); // "MM-DD"
  if (md >= "04-01" && md <= "06-15") return 0;
  if (md >= "06-16" && md <= "09-15") return 1;
  if (md >= "09-16" && md <= "12-15") return 2;
  if (md >= "03-16" && md <= "03-31") return 4;
  return 3; // 16 Dec - 15 Mar
}

export function byQuarter<T>(
  items: T[],
  date: (t: T) => string,
  amount: (t: T) => number,
): number[] {
  const out = [0, 0, 0, 0, 0];
  for (const t of items) out[quarterIndex(date(t))]! += amount(t);
  return out.map((n) => Math.round(n * 100) / 100);
}

export interface Row112A {
  isin: string;
  name: string;
  qty: number;
  salePrice: number;
  saleValue: number;
  cost: number;
  /** Bought before 1 Feb 2018: the cost may be stepped up to the 31 Jan 2018 price (grandfathering). Fill that by hand. */
  grandfathered: boolean;
  /** Brokerage and other transfer costs (not STT). */
  expenses: number;
  /** Gain after expenses. */
  gain: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Schedule 112A: long-term sales of listed shares, one row per ISIN.
 * `expenseRate` spreads transfer costs over sale value (e.g. 0.001 = 0.1% of sale value).
 */
export function schedule112A(
  realised: RealisedGain[],
  names: Map<string, string>,
  expenseRate = 0,
): Row112A[] {
  const rows = new Map<string, Row112A>();
  for (const g of realised) {
    if (g.bucket !== "LTCG") continue;
    const r = rows.get(g.symbol) ?? {
      isin: /^IN[A-Z0-9]{10}$/.test(g.symbol) ? g.symbol : "",
      name: names.get(g.symbol) ?? g.symbol,
      qty: 0,
      salePrice: 0,
      saleValue: 0,
      cost: 0,
      grandfathered: false,
      expenses: 0,
      gain: 0,
    };
    r.qty += g.qty;
    r.saleValue += g.sellValue;
    r.cost += g.buyValue;
    r.gain += g.gain;
    if (g.buyDate < "2018-02-01") r.grandfathered = true;
    rows.set(g.symbol, r);
  }
  return [...rows.values()].map((r) => ({
    ...r,
    qty: Math.round(r.qty * 1000) / 1000,
    salePrice: r2(r.saleValue / r.qty),
    saleValue: r2(r.saleValue),
    cost: r2(r.cost),
    expenses: r2(r.saleValue * expenseRate),
    gain: r2(r.gain - r.saleValue * expenseRate),
  }));
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One line for each share bought before 1 February 2018 and one for all the others, as the return wants it. */
export function schedule112ACsv(rows: Row112A[]): string {
  const head = [
    "Share/Unit acquired",
    "ISIN Code",
    "Name of the Share/Unit",
    "No. of Shares/Units",
    "Sale-price per Share/Unit",
    "Full Value of Consideration",
    "Cost of acquisition without indexation",
    "Fair Market Value per share/unit as on 31st January 2018",
    "Expenditure wholly and exclusively in connection with transfer",
    "Balance",
  ];
  const newer = rows.filter((r) => !r.grandfathered);
  const total = (k: "saleValue" | "cost" | "expenses" | "gain") => r2(newer.reduce((n, r) => n + r[k], 0));
  const body: (string | number)[][] = rows
    .filter((r) => r.grandfathered)
    .map((r) => ["On or before 31st January 2018", r.isin, r.name, r.qty, r.salePrice, r.saleValue, r.cost, "", r.expenses, r.gain]);
  if (newer.length)
    body.push(["After 31st January 2018", "INNOTREQUIRD", "CONSOLIDATED", "", "", total("saleValue"), total("cost"), "", total("expenses"), total("gain")]);
  return [head, ...body].map((l) => l.map(csvCell).join(",")).join("\n") + "\n";
}
