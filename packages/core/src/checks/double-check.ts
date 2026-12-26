import type { GainsTotals } from "./gains-report";
import type { ReportedHead } from "./form26as";

/**
 * Double check: every income head and every data source of one year, each compared with a second source.
 * A figure is called matched only when a source that did not produce it says the same. Amounts are in rupees.
 */
export type CheckStatus =
  /** Another source shows more than the entries saved in KuberFloww. */
  | "missing"
  /** A source that should be complete shows another figure. */
  | "differs"
  /** The same entry seems to be saved more than once. */
  | "repeated"
  /** Data has stopped coming in, or part of the year is absent. */
  | "stale"
  /** Nothing to compare with: the person has to confirm it. */
  | "open"
  /** The other source reports late and has not caught up yet. */
  | "waiting"
  | "ok"
  /** No such income or data in any source. */
  | "none";

/** Statuses that need the person to do something. */
export const PROBLEMS: CheckStatus[] = ["missing", "differs", "repeated", "stale"];

export type CheckGroup = "salary" | "house" | "business" | "cg" | "other" | "tds" | "fetch";

export interface Compared {
  name: string;
  amount: number;
  /** What KuberFloww has for exactly what this source covers, when that is not the full figure. */
  mine?: number;
  /** True when the source is final for the year. Otherwise it can prove that something is missing, not that a figure is wrong. */
  complete: boolean;
  /** True when KuberFloww's figure was partly taken from this source. It then agrees by itself, which proves nothing. */
  used?: boolean;
}

export interface Check {
  id: string;
  group: CheckGroup;
  title: string;
  status: CheckStatus;
  /** Null for checks that are not about an amount. */
  mine: number | null;
  sources: Compared[];
  note: string;
  details: string[];
  href: string;
}

/** Amounts per head that one outside statement (AIS or 26AS) reports. A head is absent when that statement could not tell. */
export interface Reported {
  name: "AIS" | "26AS";
  /** Date the statement was read or updated. */
  asOn: string;
  amounts: Partial<Record<Exclude<ReportedHead, "ignore">, number>>;
  tds: number | null;
  salaryPayments: number;
  salaryTds: number | null;
  /** Entries under no known head, for the person to look at. */
  others: string[];
}

export interface Entry {
  date: string;
  label: string;
  amount: number;
}

export interface CheckFacts {
  fy: string;
  today: string;
  payslips: { month: string; gross: number; tds: number; net: number }[];
  /** First and last month whose pay is taxed in this year. */
  payMonths: [string, string];
  form16: { gross: number; tds: number } | null;
  /** Figures used in the tax calculation, before charges and exemptions. */
  used: { rent: number; business: number; fno: number; intraday: number; short: number; long: number; debtFunds: number; sold: number; interest: number; deposits: number; dividends: number; tds: number };
  /** The part of those figures that comes from the person's own entries, without the AIS. */
  own: { interest: number; dividends: number; tds: number };
  /** Credits in bank entries, by category. */
  bank: { salary: Entry[]; dividend: Entry[]; unsorted: Entry[]; interest: Entry[] };
  dividendRows: Entry[];
  reported: Reported[];
  /** Newest gains report of each broker and kind, with the date it was saved. */
  gains: (GainsTotals & { asOn: string })[];
  /** Sales in this year: which report should contain them. */
  sales: { broker: string; kind: GainsTotals["kind"]; last: string }[];
  /** Sales without a purchase. */
  unmatchedSales: number;
  properties: number;
  /** Interest that saved FDs should have earned in this year so far. */
  expectedDepositInterest: number;
  fetches: FetchFact[];
}

export interface FetchFact {
  id: string;
  name: string;
  /** Last time new data came in. */
  last: string | null;
  /** Days after which it is called old. Null: not judged by age. */
  maxAge: number | null;
  /** Used by this person at all. */
  used: boolean;
  /** Parts that should be there and are not. */
  gaps: string[];
  /** Entries that differ between what was fetched and what is saved. */
  different: string[];
  repeated: string[];
  href: string;
  note?: string;
}

const EXACT = 10;
const sum = (rows: { amount: number }[]) => rows.reduce((n, r) => n + r.amount, 0);
const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
const inr = (n: number) => `${n < 0 ? "-" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000);

/** Verdict for an income amount. Any source that shows more wins, because income left out is what gets a tax notice. */
export function judge(mine: number, sources: Compared[], tolerance = EXACT): CheckStatus {
  const gap = (s: Compared) => s.amount - (s.mine ?? mine);
  if (sources.some((s) => gap(s) > tolerance)) return "missing";
  if (sources.some((s) => s.complete && gap(s) < -tolerance)) return "differs";
  const agrees = (s: Compared) => near(gap(s), 0, tolerance);
  if (near(mine, 0, tolerance) && sources.every((s) => near(s.amount, 0, tolerance))) return "none";
  if (sources.some((s) => !s.used && agrees(s) && Math.abs(s.amount) > tolerance)) return "ok";
  return sources.length && !sources.some((s) => s.used) ? "waiting" : "open";
}

/** Months "YYYY-MM" from first to last, both included. */
export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number) as [number, number];
  for (let k = `${y}-${String(m).padStart(2, "0")}`; k <= last.slice(0, 7); k = `${y}-${String(m).padStart(2, "0")}`) {
    out.push(k);
    if (++m > 12) [y, m] = [y + 1, 1];
  }
  return out;
}

/** Equal entries (same date, amount and text), which are usually one entry saved twice. */
export function repeatedEntries(rows: Entry[]): Entry[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = `${r.date}|${r.amount}|${r.label.trim().toLowerCase()}`;
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
}

const entryLine = (e: Entry) => `${e.date}  ${e.label || "No note"}  ${inr(e.amount)}`;

function diffNote(mine: number, sources: Compared[], tolerance: number): string {
  return sources
    .filter((s) => !near(s.amount, s.mine ?? mine, tolerance))
    .map((s) => {
      const d = s.amount - (s.mine ?? mine);
      if (d > 0) return `${s.name} shows ${inr(d)} more.`;
      return s.complete ? `${s.name} shows ${inr(-d)} less.` : `${s.name} shows ${inr(-d)} less so far.`;
    })
    .join(" ");
}

/** A missing amount up to this many rupees is shown, but not among the things to fix first. */
const SMALL = 100;

export function doubleCheck(f: CheckFacts): Check[] {
  const out: Check[] = [];
  const fyEnd = `${Number(f.fy.slice(0, 4)) + 1}-03-31`;
  // Banks and employers file the last quarter by 31 May, so a statement read before mid-June may still miss entries.
  const settled = `${fyEnd.slice(0, 4)}-06-15`;
  const final = (r: Reported) => r.asOn >= settled;
  const u = f.used;

  const amount = (id: string, group: CheckGroup, title: string, mine: number, sources: Compared[], href: string, more: { tolerance?: number; note?: string; details?: string[] } = {}) => {
    const tolerance = more.tolerance ?? EXACT;
    const judged = judge(mine, sources, tolerance);
    const gap = Math.max(0, ...sources.map((s) => s.amount - (s.mine ?? mine)));
    const small = judged === "missing" && gap <= SMALL;
    const status = small ? "open" : judged;
    const taken = sources.find((s) => s.used);
    const own =
      status !== "open" || small
        ? diffNote(mine, sources, tolerance)
        : taken
          ? `Tax uses ${taken.name} for what your own entries do not have, and nothing else confirms that part.`
          : "No second source yet, so this figure is not verified.";
    out.push({ id, group, title, status, mine, sources, note: [status === "none" ? "" : own, small ? "It is a small amount, but add it before filing so that the return agrees." : "", more.note].filter(Boolean).join(" "), details: more.details ?? [], href });
  };
  /** One head in AIS and 26AS. 26AS lists only what went through a TDS return, so it is final for salary alone. */
  const outside = (head: Exclude<ReportedHead, "ignore">): Compared[] =>
    f.reported.flatMap((r): Compared[] => {
      const a = r.amounts[head];
      return a === undefined ? [] : [{ name: r.name, amount: a, complete: final(r) && (r.name === "AIS" || head === "salary") }];
    });

  /** The same, with what the person's own entries say when the figure is partly taken from the AIS. */
  const withOwn = (mine: number, own: number, sources: Compared[]): Compared[] =>
    mine - own > EXACT ? [{ name: "Your own entries", amount: own, complete: false }, ...sources.map((s) => (s.name.startsWith("AIS") ? { ...s, used: true } : s))] : sources;

  // Salary
  const slipGross = f.payslips.reduce((n, p) => n + p.gross, 0);
  const slipTds = f.payslips.reduce((n, p) => n + p.tds, 0);
  const salary = f.form16?.gross ?? slipGross;
  const salaryTds = f.form16?.tds ?? slipTds;
  /** Until the year is final, a statement with 7 payments is compared with the first 7 payslips. */
  const covers = (r: Reported) => !final(r) && !f.form16 && r.salaryPayments > 0 && r.salaryPayments <= f.payslips.length;
  const firstSlips = (r: Reported, k: "gross" | "tds") => f.payslips.slice(0, r.salaryPayments).reduce((n, p) => n + p[k], 0);
  /** AIS and 26AS take salary from TDS returns, so pay without any TDS can be absent from them. */
  const untaxed = f.payslips.filter((p) => p.tds === 0).reduce((n, p) => n + p.gross, 0);
  const untaxedGap = untaxed > 0 && f.reported.some((r) => !covers(r) && r.amounts.salary !== undefined && near(salary - r.amounts.salary, untaxed, EXACT));
  const [firstMonth, lastMonth] = f.payMonths;
  // A month's payslip is expected once the month after it has begun.
  const due = monthsBetween(firstMonth, lastMonth).filter((m) => m < f.today.slice(0, 7));
  const have = new Set(f.payslips.map((p) => p.month));
  const lostMonths = f.payslips.length || f.form16 ? due.filter((m) => !have.has(m)) : [];
  amount(
    "salary",
    "salary",
    "Gross salary",
    salary,
    [
      ...(f.form16 && f.payslips.length ? [{ name: "Payslips", amount: slipGross, complete: due.length === 12 && !lostMonths.length }] : []),
      ...f.reported.flatMap((r): Compared[] => {
        const a = r.amounts.salary;
        if (a === undefined) return [];
        return [covers(r) ? { name: `${r.name} (${r.salaryPayments} payments)`, amount: a, mine: firstSlips(r, "gross"), complete: true } : { name: r.name, amount: a, complete: final(r) }];
      }),
    ],
    f.form16 ? "/app/form16" : "/app/salary",
    {
      note: [
        f.form16 ? "Your figure is from Form 16." : f.payslips.length ? "Your figure is from payslips." : "",
        untaxedGap ? `The gap equals the payslips that had no TDS (${inr(untaxed)}). AIS and 26AS can leave such pay out, but it is still taxable.` : "",
        ...f.reported.filter((r) => covers(r) && r.salaryPayments < f.payslips.length).map((r) => `The last ${f.payslips.length - r.salaryPayments} payslip(s) are not in ${r.name} yet, so they are not verified.`),
      ]
        .filter(Boolean)
        .join(" "),
    },
  );
  const net = f.payslips.reduce((n, p) => n + p.net, 0);
  const banked = sum(f.bank.salary);
  if (banked > 0 || net > 0)
    amount("salary-bank", "salary", "Salary received in the bank", net, banked > 0 ? [{ name: "Bank entries", amount: banked, complete: false }] : [], "/app/money", {
      tolerance: Math.max(100, net * 0.01),
      note: banked > 0 ? "Net pay on payslips, compared with bank credits marked Salary." : "Import your bank statement to compare net pay with what the bank received.",
    });

  // House property
  amount("rent", "house", "Rent received", u.rent, outside("rent"), "/app/money", {
    note:
      u.rent === 0 && f.properties > 0
        ? `You saved ${f.properties} propert${f.properties > 1 ? "ies" : "y"} but no rent. If one is let out, add the rent as income in a category named Rent received.`
        : u.rent === 0
          ? "No rent in any source. Statements show rent only when the tenant cuts TDS."
          : "",
  });

  // Business and capital gains: brokers' own reports
  const uncovered = f.sales.filter((s) => !f.gains.some((g) => g.broker === s.broker && g.kind === s.kind && g.asOn.slice(0, 10) >= s.last));
  const reports = (kinds: GainsTotals["kind"][], pick: (g: GainsTotals) => number, mine: number): Compared[] => {
    const rows = f.gains.filter((g) => kinds.includes(g.kind));
    if (!rows.length || uncovered.some((s) => kinds.includes(s.kind))) return [];
    return [{ name: "Broker reports", amount: rows.reduce((n, g) => n + pick(g), 0), mine, complete: true }];
  };
  const lacking = (kinds: GainsTotals["kind"][]) => {
    const names = [...new Set(uncovered.filter((s) => kinds.includes(s.kind)).map((s) => `${s.broker} ${s.kind === "fno" ? "F&O" : s.kind}`))];
    return names.length ? `No gains report that covers every sale yet: ${names.join(", ")}.` : "";
  };
  const gainsTolerance = (n: number) => Math.max(100, Math.abs(n) * 0.005);
  /** Gains can be negative, so more or less has no meaning here: a report either agrees or it does not. */
  const gain = (id: string, group: CheckGroup, title: string, mine: number, kinds: GainsTotals["kind"][], pick: (g: GainsTotals) => number, note = "") => {
    const sources = reports(kinds, pick, mine);
    const s = sources[0];
    const status: CheckStatus = s
      ? !near(s.amount, mine, gainsTolerance(mine))
        ? "differs"
        : near(mine, 0, 1) && near(s.amount, 0, 1)
          ? "none"
          : "ok"
      : lacking(kinds) || !near(mine, 0, 1)
        ? "open"
        : "none";
    const text = s && status === "differs" ? `Broker reports show ${inr(s.amount)}, KuberFloww ${inr(mine)}.` : "";
    out.push({ id, group, title, status, mine, sources, note: [text, status === "differs" ? note : "", s ? "" : lacking(kinds)].filter(Boolean).join(" "), details: [], href: "/app/portfolio" });
  };

  amount("business", "business", "Freelance, commission and business receipts", u.business, outside("business"), "/app/money", {
    note: u.business === 0 && outside("business").some((s) => s.amount > EXACT) ? "Add it as income in a category such as Freelance or Business." : "",
  });
  gain("fno", "business", "F&O profit or loss", u.fno, ["fno"], (g) => g.fno);
  const total = (g: GainsTotals) => g.intraday + g.short + g.long;
  const mineTotal = u.intraday + u.short + u.long + u.debtFunds;
  const all = reports(["shares", "funds"], total, mineTotal)[0];
  const onlySplit = all && near(all.amount, mineTotal, gainsTolerance(mineTotal)) ? "The total of intraday, short term and long term matches; only the type differs." : "";
  gain("intraday", "business", "Intraday shares", u.intraday, ["shares", "funds"], (g) => g.intraday, onlySplit);
  if (Math.abs(u.debtFunds) > 1) {
    gain("cg", "cg", "Short term and long term gains together", u.short + u.long + u.debtFunds, ["shares", "funds"], (g) => g.short + g.long, onlySplit);
  } else {
    gain("cg-short", "cg", "Short term gains", u.short, ["shares", "funds"], (g) => g.short, onlySplit);
    gain("cg-long", "cg", "Long term gains", u.long, ["shares", "funds"], (g) => g.long, onlySplit);
  }
  const unclear = f.gains.reduce((n, g) => n + g.unclear, 0);
  if (f.unmatchedSales || unclear)
    out.push({
      id: "cg-unmatched",
      group: "cg",
      title: "Sales without a purchase",
      status: "missing",
      mine: null,
      sources: [],
      note: [
        f.unmatchedSales ? `${f.unmatchedSales} sale(s) have no purchase saved, so their profit is left out.` : "",
        unclear ? `The broker's report has ${unclear} sale(s) without a date or cost.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      details: [],
      href: "/app/portfolio",
    });
  amount("sold", "cg", "Sale value of shares and funds", u.sold, outside("sold"), "/app/portfolio", { tolerance: Math.max(100, u.sold * 0.01) });

  // Other sources
  const more = (head: "interest" | "dividend", mine: number) => outside(head).filter((s) => s.amount - mine > EXACT).map((s) => s.name);
  const interestMore = more("interest", u.interest);
  amount("interest", "other", "Interest", u.interest, withOwn(u.interest, f.own.interest, outside("interest")), interestMore.includes("AIS") ? "/app/sync#upload" : "/app/money", {
    note: interestMore.includes("AIS")
      ? "Choose the AIS PDF on the Fetch & upload page and use it for tax, or import the bank statement."
      : interestMore.length
        ? "Import the bank statement, or add the interest as income in the Interest category."
        : "",
  });
  if (f.expectedDepositInterest > 100 && u.deposits < EXACT)
    out.push({
      id: "deposit-interest",
      group: "other",
      title: "Interest on saved FDs",
      status: "missing",
      mine: u.deposits,
      sources: [{ name: "Estimate from your FDs", amount: Math.round(f.expectedDepositInterest), complete: false }],
      note: "Your FDs earn interest that is taxed every year, even before they mature, but no entry or AIS line shows any yet.",
      details: [],
      href: "/app/assets",
    });
  amount("dividend", "other", "Dividends", u.dividends, withOwn(u.dividends, f.own.dividends, outside("dividend")), more("dividend", u.dividends).includes("AIS") ? "/app/sync#upload" : "/app/dividends");
  const others = f.reported.flatMap((r) => r.others.map((o) => `${r.name}: ${o}`));
  if (others.length)
    out.push({ id: "reported-other", group: "other", title: "Other amounts reported in your PAN", status: "open", mine: null, sources: [], note: "KuberFloww cannot tell which head these belong to.", details: others, href: "/app/sync#upload" });
  if (f.bank.unsorted.length)
    out.push({
      id: "unsorted",
      group: "other",
      title: "Money received that is under no head",
      status: "open",
      mine: sum(f.bank.unsorted),
      sources: [],
      note: `${f.bank.unsorted.length} credit(s) are not counted as income. Say what each one is on the Sort income page.`,
      details: [...f.bank.unsorted].sort((a, b) => b.amount - a.amount).map(entryLine),
      href: "/app/income",
    });
  const twice = [...repeatedEntries([...f.bank.interest, ...f.bank.dividend, ...f.bank.salary]), ...repeatedEntries(f.dividendRows)];
  if (twice.length)
    out.push({ id: "income-twice", group: "other", title: "Income entries that may be saved twice", status: "repeated", mine: sum(twice), sources: [], note: "Same date, amount and text. Delete the extra one if it is not a second payment.", details: twice.map(entryLine), href: "/app/money" });

  // Tax deducted
  amount(
    "tds",
    "tds",
    "TDS on all income",
    salaryTds + u.tds,
    withOwn(salaryTds + u.tds, salaryTds + f.own.tds, f.reported.flatMap((r): Compared[] => {
      if (r.tds === null) return [];
      if (covers(r) && r.salaryTds !== null) return [{ name: `${r.name} (${r.salaryPayments} salary payments)`, amount: r.salaryTds, mine: firstSlips(r, "tds"), complete: true }];
      return [{ name: r.name, amount: r.tds, complete: final(r) }];
    })),
    f.form16 ? "/app/form16" : "/app/salary",
  );

  // Fetches
  if (f.payslips.length || f.form16)
    out.push({
      id: "months",
      group: "fetch",
      title: "Payslips, month by month",
      status: lostMonths.length ? "stale" : "ok",
      mine: null,
      sources: [],
      note: lostMonths.length ? `${lostMonths.length} month(s) are missing.` : `${f.payslips.length} month(s), none missing.`,
      details: lostMonths,
      href: "/app/salary",
    });
  for (const x of f.fetches) {
    const age = x.last ? daysBetween(x.last, f.today) : null;
    const old = f.today <= fyEnd && x.maxAge !== null && age !== null && age > x.maxAge;
    const status: CheckStatus = x.different.length ? "differs" : x.repeated.length ? "repeated" : x.gaps.length || old ? "stale" : x.used ? "ok" : "none";
    out.push({
      id: `fetch-${x.id}`,
      group: "fetch",
      title: x.name,
      status,
      mine: null,
      sources: [],
      note: [
        x.different.length ? `${x.different.length} saved entr${x.different.length > 1 ? "ies differ" : "y differs"} from the source.` : "",
        x.repeated.length ? `${x.repeated.length} entr${x.repeated.length > 1 ? "ies seem" : "y seems"} to be saved twice.` : "",
        x.gaps.length > 1 ? `${x.gaps.length} parts are missing.` : (x.gaps[0] ?? ""),
        old ? `Last new data was ${age} days ago.` : "",
        x.note ?? "",
      ]
        .filter(Boolean)
        .join(" "),
      details: [...x.different, ...x.repeated, ...(x.gaps.length > 1 ? x.gaps : [])],
      href: x.href,
    });
  }
  return out;
}
