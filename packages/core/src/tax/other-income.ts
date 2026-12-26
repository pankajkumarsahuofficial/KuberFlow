/**
 * Interest and dividend for the tax figures, from three places that overlap: the Dividend page, bank entries (statement
 * import or typed in Money) and the AIS. The same money must count once, and nothing that any of them shows may be lost:
 * 1. A bank entry that is the same payout as a row of the Dividend page is left out.
 * 2. For each company or bank found on both sides, the larger of the two yearly totals counts. The AIS runs months behind,
 *    and a statement can be missing, so either side can be short.
 * 3. A bank entry that cannot be matched by name or amount may still be the same money, so of those leftovers the larger total
 *    counts. `unsure` says how much that affects. A row of the Dividend page names its company, so it always counts by itself.
 * Amounts are in rupees.
 */
import { aisCategory, type AisItem } from "./ais";
import type { PortalAis } from "../portal";

/** refund: interest on an income tax refund. deposit: FD, RD, bonds and any other interest. */
export type AisHead = "dividend" | "savings" | "deposit" | "refund";
export interface AisIncome {
  head: AisHead;
  source: string;
  amount: number;
  /** Tax the payer deducted. */
  tds: number;
  /** TAN of the payer, when the AIS shows it. */
  tan?: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(list: T[], of: (t: T) => number) => list.reduce((n, t) => n + of(t), 0);

const FUNDS = "Mutual funds";
/** Payer without its PAN or TAN. Fund dividends are reported by the registrar in one part and by the fund in another. */
function payer(head: AisHead, source: string): string {
  const name = source.replace(/\([^)]*\)?/g, " ").replace(/\s+/g, " ").trim();
  if (head === "dividend" && /mutual fund|\bMF\b|computer age management|\bcams\b|\bkfin|\bkarvy/i.test(name)) return FUNDS;
  return name || "Not named in the AIS";
}

/** The AIS often lists one payment twice, under TDS and under SFT. For each payer the larger of the two parts counts. */
function onePerPayer(rows: (AisIncome & { part: "TDS" | "SFT" })[]): AisIncome[] {
  const by = new Map<string, { head: AisHead; source: string; TDS: number; SFT: number; tds: number; tan?: string }>();
  for (const r of rows) {
    const source = payer(r.head, r.source);
    const key = `${r.head}|${source.toUpperCase()}`;
    const g = by.get(key) ?? { head: r.head, source, TDS: 0, SFT: 0, tds: 0, tan: undefined };
    // A group of funds has no single TAN.
    if (source !== FUNDS) g.tan ??= r.tan ?? /\(([A-Z]{4}\d{5}[A-Z])\)/.exec(r.source)?.[1];
    g[r.part] += r.amount;
    g.tds += r.tds;
    by.set(key, g);
  }
  return [...by.values()].map((g) => ({ head: g.head, source: g.source, amount: r2(Math.max(g.TDS, g.SFT)), tds: r2(g.tds), ...(g.tan ? { tan: g.tan } : {}) })).filter((g) => g.amount > 0 || g.tds > 0);
}

/** Savings and tax refund interest have their own heads; every other kind (FD, RD, bonds) goes with deposits. */
function headOf(code: string, what: string): AisHead | null {
  const c = aisCategory(code, what);
  if (c === "dividend") return "dividend";
  if (c !== "interest") return null;
  if (/refund/i.test(what)) return "refund";
  return /saving/i.test(what) || /\(SB\)/.test(code) ? "savings" : "deposit";
}

/** Interest and dividend in an AIS PDF. */
export function aisIncomeFromItems(items: AisItem[]): AisIncome[] {
  return onePerPayer(
    items.flatMap((i) => {
      const head = headOf(i.code, i.description);
      return head ? [{ head, source: i.source, tan: i.tan, amount: i.amount, tds: i.tds, part: i.code.startsWith("TDS") ? ("TDS" as const) : ("SFT" as const) }] : [];
    }),
  );
}

/** Interest and dividend in an AIS read from the portal's screen. */
export function aisIncomeFromPortal(ais: PortalAis): AisIncome[] {
  return onePerPayer(
    ais.rows.flatMap((r) => {
      const head = headOf("", r.what);
      return head ? [{ head, source: r.source, amount: r.amount, tds: r.tds, part: /^tds/i.test(r.part) ? ("TDS" as const) : ("SFT" as const) }] : [];
    }),
  );
}

const FILLER = new Set("LIMITED LTD PRIVATE PVT COMPANY CO CORPORATION CORP THE OF AND FOR INDIA BANK SERVICES INDUSTRIES".split(" "));
/** Words of bank narrations that say nothing about the payer. */
const NARRATION = new Set("DIV DIVIDEND FINAL INTERIM FIN INT INTEREST CREDIT CREDITED PAID ACH NACH ECS NEFT IMPS CR FD RD TD SAVINGS SAVING ACCOUNT AC FROM ON".split(" "));
/** First names shared by several listed companies: the next word must match too. */
const GROUPS = new Set("ADANI ADITYA BAJAJ BHARAT GODREJ HDFC HINDUSTAN ICICI INDIAN JSW KOTAK MAHINDRA NATIONAL POWER RELIANCE SBI TATA UNION UNITED".split(" "));
const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/** How well a narration, share name or account name fits a payer's full name. 0 = no sign that it is the same. */
export function nameScore(text: string, source: string): number {
  if (source === FUNDS) return /mutual|\bfunds?\b|\bmf\b|idcw/i.test(text) ? 3 : 0;
  const own = words(text).filter((w) => !NARRATION.has(w));
  const all = words(source);
  const main = all.filter((w) => !FILLER.has(w));
  const plain = all.filter((w) => !["LIMITED", "LTD", "PRIVATE", "PVT"].includes(w));
  const short = [all, plain, plain.filter((w) => !["OF", "AND", "THE"].includes(w)), all.filter((w) => !["OF", "AND", "THE"].includes(w))]
    .map((l) => l.map((w) => w[0]).join(""))
    .filter((a) => a.length >= 3);
  // SBI, SBIN, IRFC, BHEL
  if (own.some((w) => short.some((a) => w === a || (w.startsWith(a) && w.length === a.length + 1)))) return 3;
  const [first, second] = main;
  if (!first || first.length < 3) return 0;
  const has = (w: string) => own.some((o) => o === w || (w.length >= 5 && o.startsWith(w)));
  const joined = main.join("");
  if (second && own.some((o) => o.length >= first.length + 3 && joined.startsWith(o.slice(0, first.length + 3)))) return 4;
  if (second && has(first) && own.some((o) => o.length >= 3 && second.startsWith(o.slice(0, 4)))) return 4;
  // A share symbol by itself leaves letters out: INFY, HINDUNILVR, BAJFINANCE.
  if (own.length === 1 && own[0]!.length >= 4 && own[0]![0] === joined[0]) {
    let at = -1;
    if ([...own[0]!].every((ch) => (at = joined.indexOf(ch, at + 1)) >= 0) && !GROUPS.has(own[0]!)) return 1;
  }
  if (GROUPS.has(first) && second) return 0;
  return has(first) ? 2 : 0;
}

interface OwnItem {
  text: string;
  amount: number;
  tds: number;
  /** Money as it reached the bank, so after TDS. */
  net: boolean;
}

/** Pairs own entries with AIS payers. `own[i]` is the index of the payer, or -1. */
function pair(own: OwnItem[], ais: { source: string; amount: number; tds: number }[]): number[] {
  const at = own.map((o) => {
    let best = -1;
    let score = 0;
    ais.forEach((a, i) => {
      const s = nameScore(o.text, a.source);
      if (s > score) [best, score] = [i, s];
    });
    return best;
  });
  // Then the same amount, before or after tax, for payers and entries that no name has matched.
  ais.forEach((a, i) => {
    if (at.includes(i) || a.amount <= 0) return;
    const j = own.findIndex((o, k) => at[k] === -1 && (Math.abs(o.amount - a.amount) <= 1 || (o.net && a.tds > 0 && Math.abs(o.amount + a.tds - a.amount) <= 1)));
    if (j >= 0) at[j] = i;
  });
  return at;
}

export interface CountedDividend {
  pay_date: string;
  symbol: string;
  gross: number;
  tds: number;
  /** page: Dividend page. bank: a Money entry. ais: only the tax department has it, so there is no payment date. */
  from: "page" | "bank" | "ais";
}
/** One deductor, as Schedule TDS of the ITR asks for it. */
export interface TdsRow {
  deductor: string;
  tan: string | null;
  head: "dividend" | "interest";
  /** The year's income on which the tax was cut. */
  gross: number;
  tds: number;
}
export interface BankDividend {
  date: string;
  note: string;
  amount: number;
}
export interface DividendIncome {
  /** What counts, one row per payout; the AIS adds one row per payer. */
  rows: CountedDividend[];
  total: number;
  tds: number;
  tdsRows: TdsRow[];
  /** Bank entries left out because the Dividend page has the same payout. */
  repeats: { date: string; note: string; amount: number; same: string }[];
  /** Each place by itself, before anything is left out. */
  raw: { page: number; pageTds: number; bank: number; ais: number; aisTds: number };
  /** Without the AIS. */
  own: number;
  /** AIS dividend that may or may not be the same as entries here; it was counted once. */
  unsure: number;
}

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Bank entries that repeat a row of the Dividend page: bank index -> page index. Each page row is used once. */
function findRepeats(page: { pay_date: string; symbol: string; gross: number; tds: number }[], bank: BankDividend[]) {
  const out = new Map<number, number>();
  const used = new Set<number>();
  // A broker's report may carry the record date, weeks before the money arrives.
  for (const byName of [true, false])
    bank.forEach((b, i) => {
      if (out.has(i)) return;
      let best = -1;
      let gap = byName ? 75 : 45;
      page.forEach((p, j) => {
        const sameAmount = [p.gross, p.gross - p.tds, ...(p.tds ? [] : [p.gross * 0.9])].some((n) => Math.abs(n - b.amount) <= 1);
        if (used.has(j) || !sameAmount || (byName && !nameScore(b.note, p.symbol))) return;
        const d = days(b.date, p.pay_date);
        if (d <= gap) [best, gap] = [j, d];
      });
      if (best >= 0) {
        out.set(i, best);
        used.add(best);
      }
    });
  return out;
}

export function mergeDividends(page: Omit<CountedDividend, "from">[], bank: BankDividend[], ais: AisIncome[], fy: string): DividendIncome {
  const same = findRepeats(page, bank);
  const rows: CountedDividend[] = [
    ...page.map((p) => ({ ...p, from: "page" as const })),
    ...bank.flatMap((b, i) => (same.has(i) ? [] : [{ pay_date: b.date, symbol: b.note || "Dividend", gross: b.amount, tds: 0, from: "bank" as const }])),
  ].sort((a, b) => a.pay_date.localeCompare(b.pay_date));
  const own = rows.map((r) => ({ text: r.symbol, amount: r.gross, tds: r.tds, net: r.from === "bank" }));
  const list = ais.filter((a) => a.head === "dividend");
  const at = pair(own, list);

  /** What the AIS has beyond these entries. */
  const beyond = (mine: OwnItem[], amount: number, tds: number) => {
    const moreTds = Math.max(0, tds - sum(mine, (o) => o.tds));
    // Bank entries are after tax, so the tax belongs on top of them.
    const got = sum(mine, (o) => o.amount) + (mine.some((o) => o.net) ? moreTds : 0);
    return { gross: r2(Math.max(0, amount - got) + got - sum(mine, (o) => o.amount)), tds: r2(moreTds) };
  };
  const extra: CountedDividend[] = [];
  const add = (symbol: string, x: { gross: number; tds: number }) => {
    // The AIS is in whole rupees.
    if (x.gross >= 1 || x.tds >= 1) extra.push({ pay_date: `${Number(fy.slice(0, 4)) + 1}-03-31`, symbol, ...x, from: "ais" });
  };
  list.forEach((a, i) => {
    if (at.includes(i)) add(a.source, beyond(own.filter((_, k) => at[k] === i), a.amount, a.tds));
  });
  const left = own.filter((o, k) => at[k] === -1 && o.net);
  const aisLeft = list.filter((_, i) => !at.includes(i));
  if (left.length && aisLeft.length) add(aisLeft.map((a) => a.source).join(", "), beyond(left, sum(aisLeft, (a) => a.amount), sum(aisLeft, (a) => a.tds)));
  else for (const a of aisLeft) add(a.source, { gross: a.amount, tds: a.tds });

  const cut = [
    ...list.map((a, i) => {
      const mine = own.filter((_, k) => at[k] === i);
      return { deductor: a.source, tan: a.tan ?? null, gross: Math.max(a.amount, sum(mine, (o) => o.amount)), tds: Math.max(a.tds, sum(mine, (o) => o.tds)) };
    }),
    ...own.flatMap((o, k) => (at[k] === -1 ? [{ deductor: o.text, tan: null, gross: o.amount, tds: o.tds }] : [])),
  ];
  const out = [...rows, ...extra];
  return {
    rows: out,
    total: r2(sum(out, (r) => r.gross)),
    tds: r2(sum(out, (r) => r.tds)),
    tdsRows: cut.filter((c) => c.tds > 0).map((c) => ({ ...c, head: "dividend", gross: r2(c.gross) })),
    repeats: [...same].map(([i, j]) => ({ date: bank[i]!.date, note: bank[i]!.note, amount: bank[i]!.amount, same: page[j]!.symbol })),
    raw: {
      page: r2(sum(page, (p) => p.gross)),
      pageTds: r2(sum(page, (p) => p.tds)),
      bank: r2(sum(bank, (b) => b.amount)),
      ais: r2(sum(list, (a) => a.amount)),
      aisTds: r2(sum(list, (a) => a.tds)),
    },
    own: r2(sum(own, (o) => o.amount)),
    unsure: r2(Math.min(sum(left, (o) => o.amount), sum(aisLeft, (a) => a.amount))),
  };
}

export interface BankInterest {
  /** Narration and the name of the account it came into. */
  text: string;
  amount: number;
  kind: "savings" | "deposit";
  /** The narration names who paid it, for example a company whose bond it is, so it is not taken for some other payer's interest. */
  named?: boolean;
}
/** An FD's interest for the whole year at its rate. */
export interface ExpectedInterest {
  /** Bank, or the name given to the FD. */
  bank: string;
  amount: number;
}
export interface InterestIncome {
  savings: number;
  /** FD, RD and all other interest, including `refund` and `expected`. */
  deposit: number;
  total: number;
  /** Interest on an income tax refund. */
  refund: number;
  /** Still to come this year on saved FDs. 0 unless expected interest was given. */
  expected: number;
  /** Tax the banks deducted, from the AIS, and `expectedTds`. */
  tds: number;
  expectedTds: number;
  /** Tax already cut, by bank; without `expectedTds`. */
  tdsRows: TdsRow[];
  /** Each place by itself. */
  raw: { bank: number; ais: number; fd: number };
  /** AIS interest that may or may not be the same as entries here; it was counted once. */
  unsure: number;
}

/** A bank deducts 10% once its interest for the year crosses this (section 194A, now 393; ₹1 lakh from age 60, which the tax engine does not cover). */
export const BANK_TDS_LIMIT = 50_000;
const BANK_TDS_RATE = 0.1;

export function mergeInterest(own: BankInterest[], ais: AisIncome[], fds: ExpectedInterest[] = []): InterestIncome {
  // One line per bank: which account a narration means is often unclear, so savings and FD of a bank are compared together.
  const banks = new Map<string, { source: string; amount: number; tds: number; savings: number }>();
  for (const a of ais) {
    if (a.head === "dividend" || a.head === "refund") continue;
    const b = banks.get(a.source.toUpperCase()) ?? { source: a.source, amount: 0, tds: 0, savings: 0 };
    b.amount += a.amount;
    b.tds += a.tds;
    if (a.head === "savings") b.savings += a.amount;
    banks.set(a.source.toUpperCase(), b);
  }
  const list = [...banks.values()];
  const items = own.map((o) => ({ text: o.text, amount: o.amount, tds: 0, net: true }));
  const at = pair(items, list);
  let savings = 0;
  let deposit = 0;
  /** Deposit interest counted so far, with whose it is; `named` when the AIS gives the bank. */
  const counted: { text: string; amount: number; tds: number; named: boolean }[] = [];
  const larger = (mine: BankInterest[], theirs: typeof list) => {
    const got = sum(mine, (o) => o.amount);
    const told = sum(theirs, (t) => t.amount);
    // Rupee rounding in the AIS is not extra income.
    const useAis = told - got >= 1;
    const sav = useAis ? sum(theirs, (t) => t.savings) : sum(mine, (o) => (o.kind === "savings" ? o.amount : 0));
    savings += sav;
    deposit += (useAis ? told : got) - sav;
    if (useAis || (theirs.length === 1 && mine.length))
      theirs.forEach((t) => counted.push({ text: t.source, amount: useAis ? t.amount - t.savings : got - sav, tds: t.tds, named: true }));
    else mine.filter((o) => o.kind === "deposit").forEach((o) => counted.push({ text: o.text, amount: o.amount, tds: 0, named: o.named ?? false }));
    return Math.min(got, told);
  };
  list.forEach((b, i) => {
    if (at.includes(i)) larger(own.filter((_, k) => at[k] === i), [b]);
  });
  // Interest from a payer that the AIS does not have counts by itself; the rest may be what the AIS shows under another name.
  const alone = own.filter((o, k) => at[k] === -1 && o.named);
  larger(alone, []);
  const unsure = larger(own.filter((o, k) => at[k] === -1 && !o.named), list.filter((_, i) => !at.includes(i)));

  // Saved FDs: what is still to come at each bank, beyond the deposit interest already counted for it.
  const same = (a: string, b: string) => nameScore(a, b) > 0 || nameScore(b, a) > 0;
  const perBank: ExpectedInterest[] = [];
  for (const f of fds) {
    const at = perBank.find((p) => p.bank.toUpperCase() === f.bank.toUpperCase() || same(p.bank, f.bank));
    if (at) at.amount += f.amount;
    else perBank.push({ ...f });
  }
  const free = new Set(counted);
  let expected = 0;
  let expectedTds = 0;
  for (const f of perBank) {
    const mine = [...free].filter((c) => same(c.text, f.bank));
    mine.forEach((c) => free.delete(c));
    const got = sum(mine, (c) => c.amount);
    expected += Math.max(0, f.amount - got);
    const year = Math.max(f.amount, got);
    if (year > BANK_TDS_LIMIT) expectedTds += Math.max(0, year * BANK_TDS_RATE - sum(mine, (c) => c.tds));
  }
  // An FD entry without a bank's name may be interest of one of these FDs.
  expected = Math.max(0, expected - sum([...free].filter((c) => !c.named), (c) => c.amount));
  const refunds = ais.filter((a) => a.head === "refund");
  const refund = sum(refunds, (a) => a.amount);
  deposit += refund + expected;

  return {
    savings: r2(savings),
    deposit: r2(deposit),
    total: r2(savings + deposit),
    refund: r2(refund),
    expected: r2(expected),
    tds: r2(sum(list, (b) => b.tds) + sum(refunds, (a) => a.tds) + expectedTds),
    expectedTds: r2(expectedTds),
    tdsRows: ais
      .filter((a) => a.head !== "dividend" && a.tds > 0)
      .map((a) => ({ deductor: a.source, tan: a.tan ?? null, head: "interest", gross: a.amount, tds: a.tds })),
    raw: { bank: r2(sum(own, (o) => o.amount)), ais: r2(sum(list, (b) => b.amount) + refund), fd: r2(sum(fds, (f) => f.amount)) },
    unsure: r2(unsure),
  };
}
