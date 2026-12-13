/** Loan maths: EMI, amortisation, yearly interest/principal split, and prepayment savings. */
export interface LoanTerms {
  principal: number;
  /** Annual interest rate in percent, e.g. 8.5. */
  rate: number;
  months: number;
  /** First EMI date, ISO. */
  start: string;
}

export interface ScheduleRow {
  n: number;
  date: string;
  emi: number;
  interest: number;
  principal: number;
  balance: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function emi(principal: number, ratePct: number, months: number): number {
  const r = ratePct / 1200;
  if (months <= 0) return 0;
  if (r === 0) return r2(principal / months);
  const f = (1 + r) ** months;
  return r2((principal * r * f) / (f - 1));
}

export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

/**
 * Month-by-month schedule. `prepay` maps an EMI number to an extra amount paid with it.
 * Prepayments keep the EMI the same and shorten the loan, which saves the most interest.
 */
export function schedule(t: LoanTerms, prepay: Record<number, number> = {}, emiAmount = emi(t.principal, t.rate, t.months)): ScheduleRow[] {
  const r = t.rate / 1200;
  const rows: ScheduleRow[] = [];
  let bal = t.principal;
  for (let n = 1; bal > 0.005 && n <= t.months + 600; n++) {
    const interest = bal * r;
    let principal = Math.min(bal, emiAmount - interest + (prepay[n] ?? 0));
    if (principal < 0) principal = 0; // EMI below interest: balance would never fall
    if (bal - principal < 1 || n >= t.months) principal = bal; // rounding leftovers are settled with the last EMI
    bal -= principal;
    rows.push({ n, date: addMonths(t.start, n - 1), emi: r2(interest + principal), interest: r2(interest), principal: r2(principal), balance: r2(Math.max(0, bal)) });
    if (principal === 0) break;
  }
  return rows;
}

/** Interest and principal paid in an Indian financial year (April to March). */
export function fySplit(rows: ScheduleRow[], fyStartYear: number) {
  const from = `${fyStartYear}-04-01`;
  const to = `${fyStartYear + 1}-03-31`;
  const inFy = rows.filter((r) => r.date >= from && r.date <= to);
  return {
    interest: r2(inFy.reduce((n, r) => n + r.interest, 0)),
    principal: r2(inFy.reduce((n, r) => n + r.principal, 0)),
  };
}

/** Balance after the last EMI paid on or before `date`. */
export function outstandingOn(rows: ScheduleRow[], principal: number, date: string): number {
  const paid = rows.filter((r) => r.date <= date);
  return paid.length ? paid.at(-1)!.balance : principal;
}

/** What a one-time prepayment with EMI number `atEmi` saves. */
export function prepaymentSaving(t: LoanTerms, amount: number, atEmi: number) {
  const base = schedule(t);
  const withPrepay = schedule(t, { [atEmi]: amount });
  const interest = (rows: ScheduleRow[]) => rows.reduce((n, r) => n + r.interest, 0);
  return {
    interestSaved: r2(interest(base) - interest(withPrepay)),
    monthsSaved: base.length - withPrepay.length,
    newEnd: withPrepay.at(-1)?.date ?? t.start,
  };
}
