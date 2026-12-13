/**
 * Advance tax: four instalments in the financial year (15 Jun 15%, 15 Sep 45%, 15 Dec 75%, 15 Mar 100%).
 * Needed when tax after TDS is ₹10,000 or more. Shortfalls attract simple interest of 1% a month
 * (3 months for the first three instalments, 1 month for the last), as under the old sections 234C.
 */
export const ADVANCE_THRESHOLD = 10_000;

export interface Instalment {
  due: string;
  cumulativePct: number;
  /** Cumulative amount that should be paid by this date. */
  dueAmount: number;
  /** Paid on or before this date. */
  paid: number;
  shortfall: number;
  interest: number;
}

export interface AdvanceResult {
  needed: boolean;
  /** Tax after TDS that advance tax must cover. */
  net: number;
  instalments: Instalment[];
  totalPaid: number;
  interestEstimate: number;
  /** The next instalment not yet due, if any. */
  next: Instalment | null;
}

/** Rounded down to the nearest ₹100, as the interest rules do. */
const floor100 = (n: number) => Math.floor(n / 100) * 100;

export function advanceTax(fyStart: number, taxAfterTds: number, payments: { date: string; amount: number }[], today: string): AdvanceResult {
  const net = Math.max(0, Math.round(taxAfterTds));
  const plan: [string, number, number][] = [
    [`${fyStart}-06-15`, 15, 3],
    [`${fyStart}-09-15`, 45, 3],
    [`${fyStart}-12-15`, 75, 3],
    [`${fyStart + 1}-03-15`, 100, 1],
  ];
  const instalments = plan.map(([due, pct, months]) => {
    const dueAmount = Math.round((net * pct) / 100);
    const paid = payments.filter((p) => p.date <= due).reduce((n, p) => n + p.amount, 0);
    // The rules allow 12% and 36% to count as on time for the first two instalments.
    const tolerance = pct === 15 ? (net * 12) / 100 : pct === 45 ? (net * 36) / 100 : dueAmount;
    const shortfall = Math.max(0, dueAmount - paid);
    const interest = paid >= tolerance && pct < 75 ? 0 : floor100(shortfall) * 0.01 * months;
    return { due, cumulativePct: pct, dueAmount, paid, shortfall, interest: Math.round(interest) };
  });
  const needed = net >= ADVANCE_THRESHOLD;
  const totalPaid = payments.reduce((n, p) => n + p.amount, 0);
  return {
    needed,
    net,
    instalments,
    totalPaid,
    interestEstimate: needed ? instalments.filter((i) => i.due < today).reduce((n, i) => n + i.interest, 0) : 0,
    next: instalments.find((i) => i.due >= today) ?? null,
  };
}
