import { readableNarration } from "../bank-csv";

/**
 * Which head of the Income-tax Act money received belongs to, by the category it is saved under in Money, and who paid it,
 * so that a category given once is used for every later payment of the same payer.
 */
export interface IncomeKind {
  /** Category name in Money. */
  category: string;
  head: "Salary" | "House property" | "Business or profession" | "Other sources" | "Not income";
  /** What counts for tax. */
  counts: string;
}

/** The categories offered for money received. loadTaxData recognises the same names. */
export const INCOME_KINDS: IncomeKind[] = [
  { category: "Salary", head: "Salary", counts: "Tax is worked out from payslips or Form 16, not from the bank credit." },
  { category: "Interest", head: "Other sources", counts: "Counted in full." },
  { category: "Dividend", head: "Other sources", counts: "Counted in full, before TDS." },
  { category: "Rent received", head: "House property", counts: "Counted after the 30% standard deduction." },
  { category: "Freelance", head: "Business or profession", counts: "50% counts as income (presumptive, sec 44ADA). Only for the professions listed there." },
  { category: "Business", head: "Business or profession", counts: "6% counts as income (presumptive, sec 44AD, money received by bank or UPI)." },
  { category: "Other taxable income", head: "Other sources", counts: "Counted in full. Commission, prizes, or gifts above ₹50,000 a year from people who are not relatives." },
  { category: "Sale of investments", head: "Not income", counts: "The gain is worked out from your trades in Portfolio." },
  { category: "Own transfer or refund", head: "Not income", counts: "Your own money coming back." },
  { category: "Loan received or returned", head: "Not income", counts: "Not taxed." },
  { category: "Gift from a relative", head: "Not income", counts: "Exempt from tax. Keep a note of who gave it." },
];

const LIKE: [RegExp, string][] = [
  [/interest|byaj/i, "Interest"],
  [/dividend/i, "Dividend"],
  [/salary/i, "Salary"],
  [/freelanc|professional|consult|fees received/i, "Freelance"],
  [/business|shop|sales/i, "Business"],
  [/rent (received|income)|rental/i, "Rent received"],
];

/** The tax treatment of an income category, also for names people chose themselves. Null when tax does not look at it. */
export function incomeKind(category: string): IncomeKind | null {
  const name = category.trim().toLowerCase();
  const exact = INCOME_KINDS.find((k) => k.category.toLowerCase() === name);
  if (exact) return exact;
  const like = LIKE.find(([re]) => re.test(category))?.[1];
  return INCOME_KINDS.find((k) => k.category === like) ?? null;
}

const NOISE = new Set(
  (
    "UPI NEFT IMPS RTGS ACH NACH ECS INB MOB MMT TPT INF CMS TRANSFER TRF TFR FROM TO BY THE AND FOR OF CR DR WDL CEMTEX TRF ACHCR ACHDR CREDIT CREDITED DEBIT DEP DEPOSIT CASH PAYMENT PAY PAID SENT RECEIVED " +
    "CAPITALISED CAPITALIZED SAVINGS ACCOUNT QUARTERLY PAYOUT REVERSE ATM REF REFNO UTR TXN ID NO INR RS BANK LTD LIMITED PVT PRIVATE INDIA INTEREST INT DIV DIVIDEND FINAL INTERIM RENT SALARY BONUS REFUND REVERSAL COLLECTION " +
    "SBIN HDFC HDFCBANK ICIC ICICI UTIB AXIS PUNB KKBK KOTAK YESB IDIB BARB BKID CNRB UBIN IOBA IDBI INDB IDFB FDRL CBIN MAHB PSIB PAYTM PYTM PHONEPE GPAY GOOGLEPAY BHARATPE " +
    "OKSBI OKAXIS OKICICI OKHDFCBANK YBL IBL AXL APL SBI PNB BOB JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC"
  ).split(" "),
);

/** The part of a narration that holds the name, for the layouts where other parts could be taken for one. */
function namePart(text: string): { name: string; first?: boolean } {
  // NEFT*bank branch*reference*name (SBI)
  const neft = text.match(/(?:NEFT|RTGS)\*[^*]*\*[^*]*\*([^*]+)/);
  if (neft) return { name: neft[1]!.split("/")[0]! };
  // IMPS/reference/bank-xx123-name/remark (SBI)
  const imps = text.match(/IMPS\/\d+\/[A-Z]{3,4}-X+\d+-([^/]+)/);
  if (imps) return { name: imps[1]! };
  // ACHCr sponsor number name: the name is cut at a different length each month, so only its first word is safe.
  const ach = text.match(/ACHCR\s+\S*\d\s*\d*\s+([A-Z].*)/);
  if (ach) return { name: ach[1]!, first: true };
  return { name: text };
}

/**
 * Who a bank narration names, for example "RAMESH KUMAR" in "UPI/CR/612345678901/RAMESH KUMAR/SBIN/rent".
 * Empty when it names nobody, so that such entries are never grouped together.
 */
export function payerOf(narration: string): string {
  // Groww writes its own name with a zero in NEFT.
  const text = readableNarration(narration).toUpperCase().replace(/GR0WW/g, "GROWW");
  const { name, first } = namePart(text);
  for (const part of name.split(/[/\\*|:;@]+|\s*-\s*|\s{2,}/)) {
    const words = part.split(/[^A-Z0-9&]+/).filter((w) => w.length >= 3 && !/\d/.test(w) && !NOISE.has(w));
    if (words.length) return words.slice(0, first && words[0]!.length > 4 ? 1 : 4).join(" ");
  }
  return "";
}

/** Learns "payer -> category" from saved entries, newest first: the newest choice for a payer wins. */
export function payerCategories(saved: { note: string | null; kind: string; category_id: string | null }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of saved) {
    const payer = payerOf(t.note ?? "");
    const key = `${t.kind}|${payer}`;
    if (payer && t.category_id && !out.has(key)) out.set(key, t.category_id);
  }
  return out;
}

export interface Credit {
  date: string;
  note: string;
  /** Rupees. */
  amount: number;
}
export interface IncomeGuess {
  category: string;
  why: string;
  /** False when it is only a hint, which the person has to look at by itself. */
  likely: boolean;
}

/**
 * What the money from one payer probably is, from the words in the narrations, saved payslips and money sent to the same payer.
 * Null when nothing points to an answer. It is only a proposal: nothing counts for tax until the person confirms it.
 */
export function guessIncome(entries: Credit[], ctx: { netPays: { month: string; net: number }[]; paidTo: Set<string> }): IncomeGuess | null {
  if (!entries.length) return null;
  const texts = entries.map((e) => readableNarration(e.note).toUpperCase().replace(/GR0WW/g, "GROWW"));
  const all = (re: RegExp) => texts.every((t) => re.test(t));
  const guess = (category: string, why: string, likely = true): IncomeGuess => ({ category, why, likely });
  const payer = payerOf(entries[0]!.note);

  // Refunds first: "ITDTAX REFUND" and "REVERSE ATM WDL" say what they are.
  if (all(/ITD ?TAX ?RE|(INCOME|INC) ?TAX REFUND/))
    return guess("Own transfer or refund", "Income tax refund. The refund is not income; interest paid with it is, and comes from the AIS.");
  if (all(/^REVERSE|\bREVERSAL\b|UPI\/REF\b|\bREFUND\b/)) return guess("Own transfer or refund", "The bank returned a payment.");

  const isNet = (e: Credit) =>
    ctx.netPays.some((p) => {
      const days = (Date.parse(e.date) - Date.parse(`${p.month.slice(0, 7)}-01`)) / 86_400_000;
      return p.net > 0 && Math.abs(p.net - e.amount) < 1 && days >= 15 && days <= 75;
    });
  if (all(/\bSALARY\b|\bPAYROLL\b/)) return guess("Salary", "The narration says salary.");
  if (all(/TREASU/) && ctx.netPays.length) return guess("Salary", "From the treasury, like your government salary.");
  if (payer && entries.some(isNet)) return guess("Salary", "The same amount as the net pay on a payslip.");
  if (all(/REFYNE/)) return guess("Salary", "Salary taken early through Refyne; it is held back from the next pay.");

  if (all(/\bINT(EREST)?\.? ?(PD|CR|CREDIT|PAYOUT|PAID)\b/)) return guess("Interest", "The narration says interest.");
  if (all(/DIVIDEND|(\b|\d(ST|ND|RD))(FIN|FINAL|INT|INTERIM|SPL)?DIV(\b|\d)/)) return guess("Dividend", "The narration says dividend.");
  if (all(/\*(CENTRAL|NATIONAL SEC)[^*]*DEPOSIT/)) return guess("Interest", "The depository pays interest on gold bonds and government bonds this way.");
  if (all(/ACHCR/)) {
    const amounts = entries.map((e) => e.amount);
    const steady = entries.length >= 3 && Math.max(...amounts) <= Math.min(...amounts) * 1.1;
    return steady
      ? guess("Interest", "Nearly the same amount again and again, like interest on a bond or deposit.")
      : guess("Dividend", "Companies usually pay dividends this way.", false);
  }
  if (all(/GROWW|ZERODHA|UPSTOX|ANGEL ?ONE|MUTUAL|MUTUA\b|\bMF\b|REDEMPTION|CLEARING|\b(EDELWEISS|MOTILAL OSWAL|INVESCO) M/))
    return guess("Sale of investments", "From a broker or mutual fund. Choose Dividend instead if it was a payout.");

  if (payer && entries.every((e) => e.amount <= 2)) return guess("Own transfer or refund", "A tiny payment that apps send to check an account.");
  if (payer && ctx.paidTo.has(payer))
    return guess("Loan received or returned", "You also send money to this payer. Choose Freelance, Business or Rent received if they paid you for something.", false);
  return null;
}
