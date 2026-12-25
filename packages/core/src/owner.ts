/**
 * Works out whose data a file or broker account holds, so one person's trades, bank entries or
 * salary are not mixed into another person's saved data by mistake.
 */

/** Stands for "the user said this data is theirs" when the file or account shows no id. */
export const UNVERIFIED = "unverified";
/** Start of the id kept for a file that shows a person's name but no account number. */
export const NAME_ID = "name:";
/** Fewer saved rows than this in the same period prove nothing. */
const MIN_SAVED = 5;
/** Below this share of saved rows also present in the new data, the two look like different accounts. */
const MIN_SHARE = 0.2;

export interface OwnerCheck {
  /** Ids already accepted for this kind of data. */
  known: string[];
  /** Ids found in the new file or account; empty when it shows none. */
  ids: string[];
  /** Rows already saved for the period the new data covers, and how many of them it also contains. */
  overlap?: { saved: number; matched: number };
}

/** same: belongs with what is saved. new: nothing speaks against it. other: ask the user before saving. */
export function compareOwner({ known, ids, overlap }: OwnerCheck): "same" | "new" | "other" {
  known = known.filter((k) => !k.startsWith(NAME_ID));
  if (ids.some((i) => known.includes(i))) return "same";
  if (!ids.length && known.includes(UNVERIFIED)) return "same";
  if (overlap && overlap.saved >= MIN_SAVED) return overlap.matched / overlap.saved >= MIN_SHARE ? "same" : "other";
  if (ids.length && known.some((k) => k !== UNVERIFIED)) return "other";
  return "new";
}

interface OverlapTrade {
  date: string;
  segment: string;
  side: string;
  qty: number;
  price: number;
}
/** Symbols are left out on purpose: brokers name the same F&O contract differently in files and in their API. */
const tradeKey = (t: OverlapTrade) => [t.date, t.side.toUpperCase(), Number(t.qty).toFixed(3), Number(t.price).toFixed(1)].join("|");

/** How many saved trades of the same period and segments are also in the incoming ones. */
export function tradeOverlap(incoming: OverlapTrade[], saved: OverlapTrade[]): { saved: number; matched: number } {
  const segments = new Set(incoming.map((t) => t.segment));
  let from = "9999";
  let to = "";
  const left = new Map<string, number>();
  for (const t of incoming) {
    if (t.date < from) from = t.date;
    if (t.date > to) to = t.date;
    left.set(tradeKey(t), (left.get(tradeKey(t)) ?? 0) + 1);
  }
  const inPeriod = saved.filter((t) => t.date >= from && t.date <= to && segments.has(t.segment));
  let matched = 0;
  for (const t of inPeriod) {
    const n = left.get(tradeKey(t)) ?? 0;
    if (!n) continue;
    left.set(tradeKey(t), n - 1);
    matched++;
  }
  return { saved: inPeriod.length, matched };
}

export const maskPan = (pan: string) => `${pan.slice(0, 3).toUpperCase()}•••••${pan.slice(-2).toUpperCase()}`;

/** PANs of people (4th letter P) in a document, masked. Company and employer PANs are ignored. */
export function findPans(lines: string[]): string[] {
  const out = new Set<string>();
  for (const l of lines) for (const m of l.toUpperCase().matchAll(/\b[A-Z]{3}P[A-Z]\d{4}[A-Z]\b/g)) out.add(maskPan(m[0]));
  return [...out];
}

/** Broker client id (UCC) printed above the table in a broker report. */
export function findClientId(lines: string[]): string | null {
  for (const l of lines.slice(0, 40)) {
    const m = l.match(/\b(?:client\s*(?:id|code)|ucc|user\s*id)\b[\s:.|-]*([A-Z0-9]{4,12})\b/i);
    if (m && /\d/.test(m[1]!)) return m[1]!.toUpperCase();
  }
  return null;
}

const TITLES = /^(mr|mrs|ms|miss|shri|smt|sri|kum|dr|m\/s)$/i;
const nameParts = (name: string) =>
  name
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter((t) => t && !TITLES.test(t));

function closeSpelling(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 2) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]! <= 2;
}

/**
 * Whether two names can be one person: word order, titles, a missing middle name, initials
 * ("A K RAO", "AK RAO") and small spelling differences are allowed; a shared surname alone is not enough.
 */
export function sameName(a: string, b: string): boolean {
  let [short, long] = [nameParts(a), nameParts(b)];
  if (short.length > long.length) [short, long] = [long, short];
  if (!short.length) return true; // nothing readable to compare
  const left = [...long];
  const open: string[] = [];
  let shared = false;
  for (const t of short) {
    const i = left.indexOf(t);
    if (i < 0) open.push(t);
    else {
      left.splice(i, 1);
      if (t.length > 1) shared = true;
    }
  }
  for (const t of open) {
    const i = left.findIndex((l) => l.startsWith(t) || t.startsWith(l) || closeSpelling(l, t) || (t.length <= 3 && l[0] === t[0]));
    if (i < 0) return false;
    if (Math.min(left[i]!.length, t.length) > 3) shared = true;
    left.splice(i, 1);
  }
  return shared;
}

/** Person's name printed at the top of a bank statement or broker report. Needs at least two words, so headings are not taken for a name. */
export function findHolder(lines: string[]): string | null {
  for (const l of lines.slice(0, 40)) {
    const m = l.match(/^[\s|]*(?:account\s*(?:holder(?:'s)?)?\s*name|account\s*holder|(?:customer|client|investor)\s*name|name)\s*[:|-]*\s+([A-Z][A-Z .]{3,60})/i);
    if (!m) continue;
    const name = m[1]!.split(/\b(?:account|branch|customer|client|cif|address|e-?mail|mobile|phone|date|statement|ucc|pan|currency|ifsc|city|joint|period|from)\b/i)[0]!.trim();
    if (/\b(of|bank|symbol|isin|scheme|fund|quantity|qty|units?|price|value|company|stock|security|type|amount|segment|exchange)\b/i.test(name)) continue;
    if (nameParts(name).length >= 2) return name.replace(/\s+/g, " ");
  }
  return null;
}

/** Last four digits of the account number printed on a bank statement, as "••1234". */
export function findBankAccount(lines: string[]): string | null {
  for (const l of lines.slice(0, 80)) {
    const m = l.match(/\b(?:a\/c|account|acct)\.?\s*(?:no|number|num)\b[\s.:|_-]*([X*\d][X*\d-]{4,24})/i);
    const last = m?.[1]!.match(/\d{4}$/)?.[0];
    if (last) return `••${last}`;
  }
  return null;
}

interface BankKeyRow {
  date: string;
  amountPaise: number;
  kind: string;
}
const bankKey = (r: BankKeyRow) => `${r.date}|${r.amountPaise}|${r.kind}`;

/**
 * Marks statement entries that are already saved. Entries are counted, so two real payments of the
 * same amount on one day are both kept, while importing the same statement again adds nothing.
 */
export function markBankDuplicates<T extends BankKeyRow>(incoming: T[], saved: BankKeyRow[]): (T & { duplicate: boolean })[] {
  const left = new Map<string, number>();
  for (const s of saved) left.set(bankKey(s), (left.get(bankKey(s)) ?? 0) + 1);
  return incoming.map((r) => {
    const n = left.get(bankKey(r)) ?? 0;
    if (n) left.set(bankKey(r), n - 1);
    return { ...r, duplicate: n > 0 };
  });
}
