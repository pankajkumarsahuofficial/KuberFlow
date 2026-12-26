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
    "UPI NEFT IMPS RTGS ACH NACH ECS INB MOB MMT TPT INF CMS TRANSFER TRF TFR FROM TO BY THE AND FOR OF CR DR CREDIT CREDITED DEBIT DEP DEPOSIT CASH PAYMENT PAY PAID SENT RECEIVED " +
    "REF REFNO UTR TXN ID NO INR RS BANK LTD LIMITED PVT PRIVATE INDIA INTEREST INT DIV DIVIDEND FINAL INTERIM RENT SALARY BONUS REFUND REVERSAL COLLECTION " +
    "SBIN HDFC HDFCBANK ICIC ICICI UTIB AXIS PUNB KKBK KOTAK YESB IDIB BARB BKID CNRB UBIN IOBA IDBI INDB IDFB FDRL CBIN MAHB PSIB PAYTM PYTM PHONEPE GPAY GOOGLEPAY BHARATPE " +
    "OKSBI OKAXIS OKICICI OKHDFCBANK YBL IBL AXL APL SBI PNB BOB JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC"
  ).split(" "),
);

/**
 * Who a bank narration names, for example "RAMESH KUMAR" in "UPI/CR/612345678901/RAMESH KUMAR/SBIN/rent".
 * Empty when it names nobody, so that such entries are never grouped together.
 */
export function payerOf(narration: string): string {
  for (const part of narration.toUpperCase().split(/[/\\*|:;@]+|\s*-\s*|\s{2,}/)) {
    const words = part.split(/[^A-Z0-9&]+/).filter((w) => w.length >= 3 && !/\d/.test(w) && !NOISE.has(w));
    if (words.length) return words.slice(0, 4).join(" ");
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
