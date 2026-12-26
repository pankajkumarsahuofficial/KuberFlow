"use client";

import { db } from "@/lib/db";

/** Everything KuberFloww can read data from: how it is fetched, when it last was, and where it shows. Used by the Data page and by the line at the top of the pages that show the data. */
export interface Source {
  name: string;
  what: string;
  /** Pulled straight from the broker, no file needed. */
  fetch?: { label: string; href: string; needs?: string };
  /** Opens the site's own page where the report is downloaded. */
  open?: { label: string; href: string };
  /** Exactly what to click on that site. */
  steps?: string;
  /** imports.source / statement_holdings.source values that count as "synced". */
  marks: string[];
  /** Which data this source fills, to show "data till" (see the coverage keys in loadDataStatus). */
  till?: string[];
  /** Pages that show the data. */
  pages: [string, string][];
  /** The card on the Data page this source belongs to. */
  card: CardId;
}

export type CardId = "upstox" | "groww" | "zerodha" | "kotak" | "cas" | "demat" | "ekosh" | "incometax" | "form16" | "bank";

export const SOURCES: Source[] = [
  {
    name: "Upstox",
    card: "upstox",
    pages: [["/app/portfolio", "Portfolio"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    till: ["trades:upstox", "hold:upstox"],
    what: "Shares, mutual funds and 3 years of trades",
    fetch: { label: "Fetch", href: "/api/upstox/connect" },
    marks: ["upstox_api", "upstox", "upstox_analytics", "upstox_tradebook"],
  },
  {
    name: "Zerodha",
    card: "zerodha",
    pages: [["/app/portfolio", "Portfolio"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    till: ["trades:zerodha", "hold:zerodha"],
    what: "Holdings and today's trades; older trades from the tradebook",
    fetch: { label: "Fetch", href: "/api/zerodha/connect", needs: "zerodha" },
    open: {
      label: "Open Console tradebook",
      href: "https://console.zerodha.com/reports/tradebook",
    },
    steps: "Pick the date range, click Download, choose XLSX.",
    marks: ["zerodha", "zerodha_api", "zerodha_tradebook"],
  },
  {
    name: "Groww: share holdings (API)",
    card: "groww",
    pages: [["/app/portfolio", "Portfolio"]],
    till: ["hold:groww"],
    what: "Current share holdings with your Groww API key",
    fetch: { label: "Fetch", href: "/api/groww/sync", needs: "groww" },
    marks: ["groww"],
  },
  ...(
    [
      [
        "Groww: Mutual Funds order history",
        "All fund buys/sells (for gains and tax)",
        "Transactions → Mutual Funds - Order history. Pick the full period.",
        ["mf_report"],
      ],
      [
        "Groww: Stocks order history",
        "All share trades",
        "Transactions → Stocks - Order history. Pick the full period.",
        ["groww_tradebook"],
      ],
      [
        "Groww: Mutual Funds holdings statement",
        "What you hold today in funds",
        "Holdings → Mutual Funds - Holdings statement.",
        ["groww_mf"],
      ],
      [
        "Groww: Stocks holdings statement",
        "What you hold today in shares",
        "Holdings → Stocks - Holdings statement.",
        ["groww_statement"],
      ],
      [
        "Groww: Dividend report",
        "Dividends received (for tax)",
        "Profit & Loss → Dividend report. Set From to 1 Apr of the year.",
        ["dividend_report"],
      ],
    ] as [string, string, string, string[]][]
  ).map(([name, what, steps, marks]): Source => ({
    name,
    card: "groww",
    pages: marks[0] === "dividend_report" ? [["/app/dividends", "Dividend"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]] : [["/app/portfolio", "Portfolio"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    what,
    till:
      marks[0] === "mf_report"
        ? ["trades:cas"]
        : marks[0] === "groww_tradebook"
          ? ["trades:groww"]
          : marks[0] === "dividend_report"
            ? ["dividends"]
            : marks.map((m) => `hold:${m}`),
    open: {
      label: "Open Groww reports",
      href: "https://groww.in/user/profile/report",
    },
    steps: `${steps} Click Download (Excel).`,
    marks,
  })),
  {
    name: "Kotak Neo",
    card: "kotak",
    pages: [["/app/portfolio", "Portfolio"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    till: ["trades:kotak"],
    what: "Trades (Kotak's API needs MPIN, which KuberFloww never asks for)",
    open: { label: "Open Kotak Neo", href: "https://neo.kotaksecurities.com/" },
    steps: "Reports → Trade book → pick dates → Download (Excel or CSV).",
    marks: ["kotak_tradebook"],
  },
  {
    name: "All mutual funds (CAS)",
    card: "cas",
    pages: [["/app/portfolio", "Portfolio"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    till: ["trades:cas"],
    what: "Every fund from every app, in one statement",
    open: { label: "Open MF Central", href: "https://www.mfcentral.com/" },
    steps:
      "Log in → Reports → CAS → Detailed, full period. The PDF comes by email; its password is the one you set.",
    marks: ["cas_pdf"],
  },
  {
    name: "Demat statement (NSDL/CDSL)",
    card: "demat",
    pages: [["/app/portfolio", "Portfolio"]],
    till: ["hold:nsdl", "hold:cdsl", "hold:depository"],
    what: "All shares and funds held in demat",
    open: { label: "Open NSDL CAS", href: "https://nsdlcas.nsdl.com/" },
    steps:
      "Monthly CAS comes by email; or request it here. Password is usually your PAN + date of birth.",
    marks: ["nsdl", "cdsl", "depository"],
  },
  {
    name: "Income tax AIS",
    card: "incometax",
    pages: [["/app/ais", "AIS"], ["/app/dividends", "Dividend"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    what: "Interest, dividend and TDS that banks and companies reported, for your tax",
    open: {
      label: "Open income tax portal",
      href: "https://eportal.incometax.gov.in/iec/foservices/#/login",
    },
    steps:
      "Log in → e-File → Income Tax Returns → View AIS → AIS → Download PDF. Password: PAN in small letters + date of birth (DDMMYYYY).",
    marks: ["portal_ais", "ais"],
  },
  {
    name: "Form 16",
    card: "form16",
    pages: [["/app/form16", "Form 16"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    till: ["form16"],
    what: "Salary and TDS from your employer",
    steps: "Get the PDF from your employer's HR/payroll portal.",
    marks: ["form16"],
  },
  {
    name: "CG e-Kosh salary statement",
    card: "ekosh",
    pages: [["/app/salary", "Salary"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    till: ["salary"],
    what: "Month-wise pay, GPF/NPS, income tax deducted (Chhattisgarh government employees)",
    open: {
      label: "Open e-Kosh report",
      href: "https://ekoshonline.cg.gov.in/employeecorner/Reports/RptYearlySalDeduction.aspx",
    },
    steps:
      "Log in to e-Kosh Employee Corner → Yearly Salary / Deduction report → pick the financial year → Show → export or save as Excel (or PDF).",
    marks: ["portal_ekosh", "salary_statement"],
  },
  {
    name: "Bank account",
    card: "bank",
    pages: [["/app/money", "Expenses"], ["/app/income", "Sort income"], ["/app/dividends", "Dividend"], ["/app/tax", "My tax"], ["/app/itr", "ITR filing"]],
    till: ["bank"],
    what: "Spending and income",
    steps:
      "Net banking → Account statement → pick dates → Download as Excel or CSV.",
    marks: ["bank_csv"],
  },
];

export interface DataStatus {
  /** imports.source or statement_holdings.source -> when it was last read. */
  last: Map<string, string>;
  /** Coverage key -> the latest date the data reaches. */
  till: Map<string, string>;
  /** Brokers with a saved API key. */
  keys: Set<string>;
}

export async function loadDataStatus(): Promise<DataStatus> {
  const newest = async (table: string, col: string, filter?: [string, string]): Promise<string | undefined> => {
    let q = db().from(table).select(col).order(col, { ascending: false }).limit(1);
    if (filter) q = q.eq(filter[0], filter[1]);
    const { data } = await q;
    return (data as unknown as Record<string, string>[] | null)?.[0]?.[col];
  };
  const brokers = ["upstox", "zerodha", "groww", "kotak", "cas"];
  const [imp, hold, creds, ais, form16, dividends, bank, salary, ...trades] = await Promise.all([
    db().from("imports").select("source,created_at").order("created_at", { ascending: false }).limit(500),
    db().from("statement_holdings").select("source,as_on").order("as_on", { ascending: false }).limit(200),
    db().from("broker_credentials").select("broker"),
    newest("tax_deductions", "created_at", ["section", "AIS:from"]),
    newest("form16", "created_at"),
    newest("dividends", "pay_date"),
    newest("transactions", "txn_date"),
    newest("payslips", "month"),
    ...brokers.map((b) => newest("trades", "trade_date", ["broker", b])),
  ]);
  const last = new Map<string, string>();
  const till = new Map<string, string>();
  const put = (m: Map<string, string>, k: string, d: string | undefined) => {
    if (d && (!m.has(k) || m.get(k)! < d)) m.set(k, d);
  };
  for (const r of imp.data ?? []) put(last, r.source, r.created_at);
  for (const r of hold.data ?? []) {
    put(last, r.source, r.as_on);
    put(till, `hold:${r.source}`, r.as_on);
  }
  put(last, "ais", ais);
  put(last, "form16", form16);
  put(till, "form16", form16);
  put(till, "dividends", dividends);
  put(till, "bank", bank);
  put(till, "salary", salary);
  brokers.forEach((b, i) => put(till, `trades:${b}`, trades[i]));
  return { last, till, keys: new Set((creds.data ?? []).map((c) => c.broker as string)) };
}

const newestOf = (m: Map<string, string>, keys: string[]) => keys.map((k) => m.get(k)).filter(Boolean).sort().pop();
/** When a source was last read, and the date its data reaches. */
export const sourceDates = (s: Source, st: Pick<DataStatus, "last" | "till">) => ({ when: newestOf(st.last, s.marks), till: newestOf(st.till, s.till ?? []) });
