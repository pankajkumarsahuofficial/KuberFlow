"use client";

import {
  aisIncomeFromItems,
  aisIncomeFromPortal,
  assetValue,
  checkLots,
  doubleCheck,
  fromPaise,
  headOfAisLine,
  incomeKind,
  isEkoshFile,
  mergeHoldings,
  parse26As,
  parseAisLines,
  payslipMonths,
  planPortalSalary,
  readEkoshSalary,
  readGainsTotals,
  roundedRepeats,
  tradeFingerprint,
  type AisIncome,
  type AssetLike,
  type Check,
  type CheckFacts,
  type Entry,
  type FetchFact,
  type ReportedHead,
  type Reported,
  type SalaryMonth,
} from "@kuberflow/core";
import { db, fyOf, listAccounts, listCategories, listTrades, listTxns, today, type TradeRec } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";
import { EKOSH_SOURCE, latestPortalAis } from "@/lib/portal-import";
import { readTable } from "@/lib/read-table";
import { loadTaxData } from "@/lib/tax-data";
import { listRecords, openRecord, type RecordFile } from "@/lib/tax-records";

type Row = Record<string, unknown>;
const paise = (v: unknown) => fromPaise(Number(v ?? 0));

/** Tables from later migrations may not exist yet; that is "no rows". */
async function rows(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const { data, error } = await q;
  if (error && !/does not exist|schema cache/i.test(error.message)) throw new Error(error.message);
  return (data ?? []) as Row[];
}

const newest = (files: RecordFile[]) => [...files].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** Adds up reported lines per head. */
function reported(name: Reported["name"], asOn: string, lines: { head: ReportedHead; amount: number; label: string }[], tds: number | null, salaryPayments: number, salaryTds: number | null): Reported {
  const amounts: Reported["amounts"] = { salary: 0, interest: 0, dividend: 0, rent: 0, business: 0 };
  for (const l of lines) if (l.head !== "ignore" && l.head !== "other") amounts[l.head] = (amounts[l.head] ?? 0) + l.amount;
  const others = lines.filter((l) => l.head === "other" && l.amount > 0).map((l) => `${l.label}, ₹${Math.round(l.amount).toLocaleString("en-IN")}`);
  return { name, asOn, amounts, tds, salaryPayments, salaryTds, others };
}

/** Interest and dividend as the tax figures take them: AIS can list one payment under both its TDS and SFT parts. */
function oncePerPayer(r: Reported, rows: AisIncome[]): Reported {
  const sum = (dividend: boolean) => rows.filter((x) => (x.head === "dividend") === dividend).reduce((n, x) => n + x.amount, 0);
  return { ...r, amounts: { ...r.amounts, interest: sum(false), dividend: sum(true) } };
}

/** The year's AIS: as read from the portal, else the PDF. `problem` says why a stored PDF could not be used. */
async function loadAis(files: RecordFile[], fy: string): Promise<{ is: Reported | null; problem: string | null }> {
  const portal = await latestPortalAis(files, fy);
  if (portal) {
    const { rows: lines, salary } = portal.ais;
    return {
      is: oncePerPayer(reported("AIS", portal.file.updatedAt, lines.map((r) => ({ head: headOfAisLine(r.what), amount: r.amount, label: `${r.what}, ${r.source}` })), lines.reduce((n, r) => n + r.tds, 0), salary.payments, salary.tds), aisIncomeFromPortal(portal.ais)),
      problem: null,
    };
  }
  const [pdf] = newest(files.filter((f) => f.fy === fy && /(^|_)AIS(_|\.).*pdf$/i.test(f.name)));
  if (!pdf) return { is: null, problem: null };
  try {
    const ais = parseAisLines(await pdfLines(await openRecord(pdf)));
    if (!ais.items.length) return { is: null, problem: "The AIS PDF is a picture, so it cannot be read. Download it again from the portal." };
    const lines = ais.items.map((i) => {
      const head = headOfAisLine(i.description);
      return { head: head === "other" && i.category !== "other" ? (i.category === "securitiesSold" ? "sold" : i.category === "mfPurchase" ? "ignore" : i.category) : head, amount: i.amount, label: `${i.description}, ${i.source}` } as const;
    });
    // Tax is read only from detail rows, and some layouts have none: 0 then means "not known".
    return { is: oncePerPayer(reported("AIS", pdf.updatedAt, lines, ais.tds || null, 0, null), aisIncomeFromItems(ais.items)), problem: null };
  } catch (e) {
    return { is: null, problem: /password/i.test((e as Error).message) ? "The AIS PDF is locked with a password. Choose it on the Data page, which asks for the password." : `The AIS PDF could not be read: ${(e as Error).message}` };
  }
}

async function load26As(files: RecordFile[], fy: string): Promise<{ is: Reported | null; problem: string | null }> {
  const [pdf] = newest(files.filter((f) => f.fy === fy && /26AS.*\.pdf$/i.test(f.name)));
  if (!pdf) return { is: null, problem: null };
  try {
    const r = parse26As(await pdfLines(await openRecord(pdf)));
    if (!r || (r.fy && r.fy !== fy)) return { is: null, problem: `${pdf.name} is not the 26AS of this year.` };
    if (!r.addsUp) return { is: null, problem: `The entries in ${pdf.name} do not add up to its own totals, so it is not used.` };
    const pay = r.rows.filter((x) => x.head === "salary");
    const sum = (list: typeof pay) => Math.round(list.reduce((n, x) => n + x.tds, 0) * 100) / 100;
    return {
      is: reported("26AS", r.asOn ?? pdf.updatedAt, r.rows.map((x) => ({ head: x.head, amount: x.amount, label: `Section ${x.section}, ${x.deductor}` })), sum(r.rows), pay.length, sum(pay)),
      problem: null,
    };
  } catch (e) {
    return { is: null, problem: /password/i.test((e as Error).message) ? "The 26AS PDF is locked with a password." : `The 26AS PDF could not be read: ${(e as Error).message}` };
  }
}

/** The newest yearly report of each broker and kind among this year's files. */
async function loadGains(files: RecordFile[], fy: string): Promise<CheckFacts["gains"]> {
  const mine = newest(files.filter((f) => f.fy === fy && /\.xlsx$/i.test(f.name) && /gain|tax_report|tax_pnl/i.test(f.name)));
  if (!mine.length) return [];
  const XLSX = await import("@e965/xlsx");
  const best = new Map<string, CheckFacts["gains"][number]>();
  const read = await Promise.all(mine.map(async (f) => ({ f, bytes: new Uint8Array(await (await openRecord(f)).arrayBuffer()) })));
  for (const { f, bytes } of read) {
    let wb;
    try {
      wb = XLSX.read(bytes, { type: "array" });
    } catch {
      continue; // A locked or damaged file: the broker's report then counts as missing.
    }
    const sheets = Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[n]!, { header: 1, raw: true, defval: null })]));
    for (const g of readGainsTotals(sheets)) if (!best.has(`${g.broker}|${g.kind}`)) best.set(`${g.broker}|${g.kind}`, { ...g, asOn: f.updatedAt });
  }
  return [...best.values()];
}

const HEAD_CATEGORY = {
  salary: /salary/i,
  dividend: /dividend/i,
  interest: /interest|byaj/i,
};

/** Funds bought through Groww are saved as "cas" too, and Groww's fund report covers both. */
const reportBroker = (t: TradeRec) => (t.segment === "MF" && t.broker === "cas" ? "groww" : t.broker);
const reportKind = (t: TradeRec) => (t.segment === "MF" ? "funds" : t.segment === "FO" ? "fno" : "shares");

/** Trades that two different sources gave. Equal trades from one broker can be two real fills, so those are not listed. */
function savedByTwo(trades: TradeRec[]): TradeRec[] {
  const first = new Map<string, string>();
  return trades.filter((t) => {
    if (t.broker_trade_id?.startsWith("history-")) return false;
    const k = tradeFingerprint({ ...t, date: t.trade_date });
    const b = first.get(k);
    if (b === undefined) first.set(k, t.broker);
    return b !== undefined && b !== t.broker;
  });
}

/** The year's newest e-Kosh statement among the stored files. */
async function loadEkosh(files: RecordFile[], fy: string): Promise<{ file: RecordFile | undefined; months: SalaryMonth[]; problem: string | null }> {
  const [file] = newest(files.filter((f) => f.fy === fy && isEkoshFile(f.name)));
  if (!file) return { file, months: [], problem: null };
  const opened = await openRecord(file);
  try {
    return { file, months: readEkoshSalary(await readTable(opened)), problem: null };
  } catch (e) {
    return { file, months: [], problem: `${file.name} could not be read: ${(e as Error).message}` };
  }
}

let listing: Promise<RecordFile[]> | null = null;
/** The list of years and the checks start together, so they share one listing of the stored files. */
const storedFiles = () => (listing ??= listRecords().finally(() => {
  listing = null;
}));

/** Years that can be checked: this year and every earlier year with a stored file, newest first. */
export async function checkYears(allowed: boolean): Promise<string[]> {
  const now = fyOf(today());
  const y = Number(now.slice(0, 4));
  const recent = [y, y - 1, y - 2].map((s) => fyOf(`${s}-06-01`));
  const stored = allowed ? (await storedFiles()).map((f) => f.fy).filter((fy) => /^\d{4}-\d\d$/.test(fy) && fy <= now) : [];
  return [...new Set([...recent, ...stored])].sort().reverse();
}

export async function loadChecks(fy: string, allowed: boolean): Promise<Check[]> {
  const now = today();
  const start = Number(fy.slice(0, 4));
  const [from, to] = [`${start}-04-01`, `${start + 1}-03-31`];
  const current = fy === fyOf(now);
  const files = allowed ? storedFiles() : Promise.resolve([]);

  const [data, trades, cats, accounts, txns, divs, imports, held, assets, allSlips, ais, as26, gains, { file: ekosh, months: fetched, problem: ekoshProblem }] = await Promise.all([
    loadTaxData(fy, false),
    listTrades(),
    listCategories(),
    listAccounts(),
    listTxns(from, to),
    rows(db().from("dividends").select("symbol,pay_date,gross_paise,tds_paise").gte("pay_date", from).lte("pay_date", to)),
    rows(db().from("imports").select("source,created_at").order("created_at", { ascending: false }).limit(1000)),
    rows(db().from("statement_holdings").select("source,as_on,isin,name,kind,qty,value_paise").order("as_on", { ascending: false }).limit(1000)),
    rows(db().from("assets").select("*").eq("closed", false)),
    // Salary months can start one month before the year (see payslipMonths); the exact range is picked below.
    rows(db().from("payslips").select("*").gte("month", `${start}-03-01`).lte("month", to).order("month")),
    files.then((f) => loadAis(f, fy)),
    files.then((f) => load26As(f, fy)),
    files.then((f) => loadGains(f, fy)),
    files.then((f) => loadEkosh(f, fy)),
  ]);

  // Payslips of the year, and the same months as e-Kosh gave them.
  const paidNextMonth = imports.some((i) => i.source === EKOSH_SOURCE);
  const [firstPay, lastPay] = payslipMonths(fy, paidNextMonth);
  const slips = allSlips.filter((p) => String(p.month) >= firstPay && String(p.month) <= lastPay);
  const saved: SalaryMonth[] = slips.map((p) => ({
    month: String(p.month).slice(0, 7),
    basic: paise(p.basic_paise),
    hra: paise(p.hra_paise),
    special: paise(p.special_allowance_paise),
    other: paise(p.other_earnings_paise),
    pf: paise(p.pf_employee_paise),
    pt: paise(p.professional_tax_paise),
    tds: paise(p.tds_paise),
    net: paise(p.net_pay_paise),
  }));
  const plan = planPortalSalary(fetched, saved, []);
  const salaryDiff = [...plan.kept.map((m) => `${m}: the payslip differs from e-Kosh`), ...plan.save.map((m) => `${m.month}: in e-Kosh, no payslip saved`)];

  // Money received, by the category it was given.
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const income = txns.filter((t) => t.kind === "income").map((t) => ({ cat: (t.category_id && catName.get(t.category_id)) || "", entry: { date: t.txn_date, label: t.note ?? "", amount: fromPaise(t.amount_paise) } satisfies Entry }));
  const inCat = (re: RegExp) => income.filter((i) => re.test(i.cat)).map((i) => i.entry);
  const interest = inCat(HEAD_CATEGORY.interest);
  const banks = new Set(accounts.filter((a) => a.kind === "bank").map((a) => a.id));
  const bankMonths = new Set(txns.filter((t) => banks.has(t.account_id)).map((t) => t.txn_date.slice(0, 7)));
  const monthsSoFar = Array.from({ length: 12 }, (_, i) => `${start + (i > 8 ? 1 : 0)}-${String(((i + 3) % 12) + 1).padStart(2, "0")}`).filter((m) => m < now.slice(0, 7));

  // Gains before charges, as the brokers' reports state them.
  const realised = [...data.realised, ...data.otherRealised];
  const bucket = (b: string) => realised.filter((g) => g.bucket === b).reduce((n, g) => n + g.gain, 0);
  const inYear = trades.filter((t) => fyOf(t.trade_date) === fy);
  const sales = new Map<string, CheckFacts["sales"][number]>();
  for (const t of inYear) {
    if (t.side !== "SELL" && t.segment !== "FO") continue;
    const k = `${reportBroker(t)}|${reportKind(t)}`;
    const had = sales.get(k);
    if (!had || had.last < t.trade_date) sales.set(k, { broker: reportBroker(t), kind: reportKind(t), last: t.trade_date });
  }

  const end = to < now ? to : now;
  const expectedDepositInterest = assets
    .filter((a) => a.kind === "fd")
    .reduce((n, a) => {
      const fd = { ...a, current_value_paise: null } as unknown as AssetLike;
      return n + fromPaise(assetValue(fd, end).value - assetValue(fd, from).value);
    }, 0);

  const statements = mergeHoldings(
    held.map((r) => ({ source: String(r.source), asOn: String(r.as_on), isin: String(r.isin ?? ""), name: String(r.name ?? r.isin), kind: String(r.kind), valuePaise: Number(r.value_paise), qty: Number(r.qty) })),
  ).held;
  const incomplete = current && statements.length
    ? checkLots(
        data.lots,
        statements.map((h) => ({ ...h, value: h.valuePaise / 100 })),
        data.isMf,
        (k) => data.names.get(k) ?? k,
      ).incomplete
    : [];

  /** Latest day on which any of these sources brought something in. */
  const last = (sources: string[]) =>
    [...imports.filter((i) => sources.includes(String(i.source))).map((i) => String(i.created_at)), ...held.filter((h) => sources.includes(String(h.source))).map((h) => String(h.as_on))].sort().at(-1) ?? null;
  const broker = (id: string, name: string, sources: string[]): FetchFact => ({
    id,
    name,
    last: last(sources),
    maxAge: 35,
    used: last(sources) !== null || trades.some((t) => reportBroker(t) === id),
    gaps: allowed
      ? [...sales.values()].filter((s) => s.broker === id && !gains.some((g) => g.broker === id && g.kind === s.kind)).map((s) => `Gains report for FY ${fy}, ${s.kind === "fno" ? "F&O" : s.kind}`)
      : [],
    different: [],
    repeated: [],
    href: "/app/sync",
  });
  const doubled = [
    ...roundedRepeats(trades.filter((t) => t.segment === "MF" && !t.broker_trade_id?.startsWith("history-")).map((t) => ({ ...t, date: t.trade_date }))).map((r) => r.repeat),
    ...savedByTwo(trades),
  ].filter((t) => current || fyOf(t.trade_date) === fy);

  const finished = to < now;
  const document = (id: string, name: string, got: { is: Reported | null; problem: string | null }, maxAge: number | null, wanted: boolean): FetchFact => ({
    id,
    name,
    last: got.is?.asOn ?? null,
    maxAge,
    used: got.is !== null,
    gaps: [
      ...(got.problem ? [got.problem] : wanted && !got.is ? [`${name} of FY ${fy} is not in Tax records`] : []),
      ...(finished && got.is && got.is.asOn < `${start + 1}-06-15` ? [`It was read on ${got.is.asOn.slice(0, 10)}, before the last quarter was filed. Download it again.`] : []),
    ],
    different: [],
    repeated: [],
    href: id === "ais" && got.problem ? "/app/sync#upload" : "/app/sync#incometax",
  });
  const fetches: FetchFact[] = [
    ...(allowed
      ? [
          { id: "ekosh", name: "e-Kosh salary", last: ekosh?.updatedAt ?? null, maxAge: 45, used: Boolean(ekosh), gaps: ekoshProblem ? [ekoshProblem] : paidNextMonth && !ekosh ? [`e-Kosh statement of FY ${fy} is not in Tax records`] : [], different: salaryDiff, repeated: [], href: "/app/sync#ekosh" },
          document("ais", "AIS", ais, 125, fy >= "2020-21"),
          document("26as", "Form 26AS", as26, null, finished),
        ]
      : []),
    broker("upstox", "Upstox", ["upstox_api", "upstox", "upstox_analytics", "upstox_tradebook"]),
    broker("groww", "Groww", ["groww", "groww_statement", "groww_mf", "groww_tradebook", "mf_report"]),
    broker("zerodha", "Zerodha", ["zerodha", "zerodha_api", "zerodha_tradebook"]),
    {
      id: "bank",
      name: "Bank entries",
      last: txns.find((t) => banks.has(t.account_id))?.txn_date ?? null,
      maxAge: null,
      used: bankMonths.size > 0,
      gaps: monthsSoFar.filter((m) => !bankMonths.has(m)).map((m) => `${m}: no bank entry`),
      different: [],
      repeated: [],
      href: "/app/sync#bank",
      note: bankMonths.size ? undefined : "Without bank statements, income that no one reported cannot be found.",
    },
    ...(current
      ? [
          {
            id: "holdings",
            name: "Holdings against saved purchases",
            last: null,
            maxAge: null,
            used: statements.length > 0,
            gaps: [],
            different: incomplete.map((i) => `${i.name}: purchases give ${Math.round(i.have * 1000) / 1000}, the statement says ${Math.round(i.want * 1000) / 1000}`),
            repeated: [],
            href: "/app/portfolio",
          },
        ]
      : []),
    { id: "trades-twice", name: "Trades saved twice", last: null, maxAge: null, used: inYear.length > 0, gaps: [], different: [], repeated: doubled.map((t) => `${t.trade_date}: ${t.symbol}, ${t.side === "BUY" ? "bought" : "sold"} ${t.qty}`), href: "/app/portfolio", note: doubled.length ? undefined : inYear.length ? "None found." : undefined },
  ];

  const f16 = data.form16;
  return doubleCheck({
    fy,
    today: now,
    payslips: saved.map((m) => ({ month: m.month, gross: m.basic + m.hra + m.special + m.other, tds: m.tds, net: m.net ?? 0 })),
    payMonths: [firstPay, lastPay],
    form16: f16.length ? { gross: f16.reduce((n, r) => n + paise(r.gross_salary_paise), 0), tds: f16.reduce((n, r) => n + paise(r.tds_paise), 0) } : null,
    used: {
      rent: data.receipts.rent,
      business: data.receipts.professional + data.receipts.business,
      fno: (data.input.fnoIncome ?? 0) + data.charges.deductible.FUTURES + data.charges.deductible.OPTIONS,
      intraday: bucket("INTRADAY"),
      short: bucket("STCG"),
      long: bucket("LTCG"),
      debtFunds: data.debtMfGain,
      sold: realised.reduce((n, g) => n + g.sellValue, 0),
      interest: data.interest,
      deposits: data.depositInterest,
      dividends: data.dividends,
      tds: data.otherTds,
    },
    own: { interest: data.interestIncome.raw.bank, dividends: data.dividendIncome.own, tds: data.dividendIncome.raw.pageTds },
    bank: {
      salary: inCat(HEAD_CATEGORY.salary),
      dividend: inCat(HEAD_CATEGORY.dividend),
      interest,
      unsorted: income.filter((i) => !incomeKind(i.cat)).map((i) => i.entry),
    },
    dividendRows: divs.map((d) => ({ date: String(d.pay_date), label: String(d.symbol), amount: paise(d.gross_paise) })),
    reported: [ais.is, as26.is].filter((r) => r !== null),
    gains,
    sales: [...sales.values()],
    unmatchedSales: data.unmatched,
    properties: assets.filter((a) => a.kind === "property").length,
    expectedDepositInterest,
    fetches,
  });
}
