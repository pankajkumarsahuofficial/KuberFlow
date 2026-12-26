"use client";

import {
  byQuarter,
  computeGains,
  fromPaise,
  fySplit,
  itrStateCode,
  mergeReturns,
  readItrJson,
  readItrPdf,
  type FiledIncome,
  type FiledReturn,
  type GainBlock,
  type ItrBank,
  type ItrEmployer,
  type ItrInput,
  type LoanDetail,
  type PastLoss,
  type PresumptiveBusiness,
  type RealisedGain,
  type Row112A,
  type TaxPaymentRow,
} from "@kuberflow/core";
import { db, fyOf, isDebtMf, listTrades, today } from "@/lib/db";
import { loadLoans, type LoanView } from "@/lib/loans";
import { pdfLines } from "@/lib/pdf";
import { listRecords, openRecord, type RecordFile } from "@/lib/tax-records";
import type { TaxData } from "@/lib/tax-data";

export interface Profile {
  full_name?: string | null;
  phone?: string | null;
  pan?: string | null;
  date_of_birth?: string | null;
  city?: string | null;
  state?: string | null;
}

/** What the return needs beyond the tax figures, collected from the rest of the app. */
export interface ItrExtras {
  uid: string;
  email: string;
  profile: Profile;
  payments: TaxPaymentRow[];
  basic: number;
  hra: number;
  /** Debt fund sales by the tax they get (section 50AA, or 112 for units bought before April 2023). */
  debt: { short: RealisedGain[]; long: RealisedGain[] };
  loans: LoanView[];
  health: { insurer: string; policyNo: string }[];
  /** Earlier returns. They are read after the rest, because opening the PDFs takes a while. */
  returns: FiledReturn[];
  /** Files in Tax records that look like a return but could not be read. */
  unread: string[];
}

/** Portal PDFs may be locked with the PAN in small letters and the date of birth. */
async function readPdf(file: File, p: Profile): Promise<FiledReturn | null> {
  try {
    return readItrPdf(await pdfLines(file));
  } catch (e) {
    const [y, m, d] = (p.date_of_birth ?? "").split("-");
    if ((e as Error).name !== "PasswordException" || !p.pan || !d) throw e;
    return readItrPdf(await pdfLines(file, `${p.pan.toLowerCase()}${d}${m}${y}`));
  }
}

/** Reads one return: JSON of the return, the portal's pre-filled JSON, or a PDF of the return or its acknowledgement. */
export async function readReturnFile(file: File, p: Profile): Promise<FiledReturn> {
  const r = /\.json$/i.test(file.name) ? readItrJson(JSON.parse(await file.text())) : await readPdf(file, p);
  if (!r) throw new Error("This does not look like an income tax return.");
  if (p.pan && r.pan && r.pan !== p.pan.toUpperCase()) throw new Error("This return belongs to a different PAN than your profile.");
  return r;
}

/** Acknowledgements of every year whose losses can still be used, and the full returns of the last two. */
function wanted(f: RecordFile, fy: string): boolean {
  if (!/itr/i.test(f.name) || !/\.(pdf|json)$/i.test(f.name) || /intimation|preview/i.test(f.name)) return false;
  const age = Number(fy.slice(0, 4)) - Number(f.fy.slice(0, 4));
  if (!(age >= 0 && age <= 8)) return false;
  return /itr.?v|ack/i.test(f.name) || /\.json$/i.test(f.name) || age <= 1;
}

export async function recordedReturns(fy: string, p: Profile): Promise<Pick<ItrExtras, "returns" | "unread">> {
  const returns: FiledReturn[] = [];
  const unread: string[] = [];
  // Without Tax records the details can still be typed or imported, so a failure here is not fatal.
  const files = (await listRecords().catch(() => [])).filter((f) => wanted(f, fy));
  await Promise.all(
    files.map(async (f) => {
      try {
        const r = await readReturnFile(await openRecord(f), p);
        returns.push({ ...r, fy: r.fy ?? f.fy });
      } catch {
        unread.push(`${f.name} (${f.fy})`);
      }
    }),
  );
  return { returns, unread };
}

export async function loadItrExtras(fy: string, data: TaxData): Promise<ItrExtras> {
  const { data: auth } = await db().auth.getUser();
  const uid = auth.user?.id ?? "";
  const profileRow = await db().from("profiles").select("*").eq("id", uid).maybeSingle();
  if (profileRow.error) throw new Error(profileRow.error.message);
  const profile = (profileRow.data as Profile) ?? {};
  const months = data.payslips.map((s) => `${s.month}-01`);
  const [pay, slips, trades, loans, policies] = await Promise.all([
    db().from("tax_payments").select("paid_on,amount_paise,challan").eq("fy", fy),
    db().from("payslips").select("basic_paise,hra_paise").in("month", months),
    listTrades(),
    loadLoans(),
    db().from("insurance_policies").select("insurer,policy_no").eq("kind", "health"),
  ]);
  for (const r of [pay, slips]) if (r.error) throw new Error(r.error.message);
  const debt = computeGains(
    trades.filter(isDebtMf).map((t) => ({ symbol: t.isin || t.symbol, date: t.trade_date, side: t.side, qty: t.qty, price: t.price, fund: t.segment === "MF" })),
  ).realised.filter((g) => fyOf(g.sellDate) === fy);
  const isLong = (g: RealisedGain) => {
    const two = `${Number(g.buyDate.slice(0, 4)) + 2}${g.buyDate.slice(4)}`;
    return g.buyDate < "2023-04-01" && g.sellDate > two;
  };
  const total = (k: "basic_paise" | "hra_paise") => fromPaise((slips.data ?? []).reduce((n, s) => n + Number(s[k] ?? 0), 0));
  return {
    uid,
    email: auth.user?.email ?? "",
    profile,
    payments: (pay.data ?? []).map((r) => {
      // Challan text like "0510308 12/07/2025 00042": BSR code (7) and challan serial (up to 5 digits).
      const t = String(r.challan ?? "").replace(/\d{1,4}[/-]\d{1,2}[/-]\d{2,4}/g, " ");
      const bsr = t.match(/\b([0-9]{7})\b/)?.[1] ?? "";
      const serial = Number(t.replace(bsr, " ").match(/\b([0-9]{1,5})\b/)?.[1] ?? 0);
      return { bsr, date: r.paid_on as string, challan: serial, amount: fromPaise(Number(r.amount_paise)) };
    }),
    basic: total("basic_paise"),
    hra: total("hra_paise"),
    debt: { short: debt.filter((g) => !isLong(g)), long: debt.filter(isLong) },
    loans: loans.views,
    health: (policies.data ?? []).map((p) => ({ insurer: p.insurer as string, policyNo: (p.policy_no as string | null) ?? "" })),
    returns: [],
    unread: [],
  };
}

/** Details typed on the page, by field name. Only what differs from the details found in the files is kept. */
export type Typed = Record<string, string>;

export interface ItrDetails {
  /** The value of a field: what was typed, else what was found. */
  get: (key: string) => string;
  /** The first return of this year, when there is one. */
  original: { ack: string; date: string } | null;
  /** Date each earlier year's return was filed. */
  filedOn: Record<string, string>;
  banks: ItrBank[];
  income: IncomeRow[];
  dividendQuarters?: number[];
}

/** One kind of income: what the app's data shows, what the first return of the year declared, and what goes in the file. */
export interface IncomeRow {
  key: "inSalary" | "inSavings" | "inDeposit" | "inDividends" | "inOther";
  label: string;
  app: number;
  filed?: number;
  used: number;
}

export function itrDetails(fy: string, x: ItrExtras, data: TaxData, typed: Typed): ItrDetails {
  const all = mergeReturns(x.returns);
  const { person } = all;
  const f16 = data.form16[0];
  const tan = f16?.tan ?? "";
  // The employer in an older return may be a former one.
  const employer = !tan || !all.employer?.tan || all.employer.tan === tan ? all.employer : undefined;
  // A typed address is not mixed with the one from a return.
  const own = typed.flat || typed.locality || typed.pin;
  const found: Typed = {
    fatherName: person.fatherName ?? "",
    flat: own ? "" : (person.flat ?? ""),
    locality: own ? "" : (person.locality ?? ""),
    pin: own ? "" : String(person.pin ?? ""),
    city: (own ? "" : person.city) || x.profile.city || "",
    stateCode: (own ? "" : person.stateCode) || itrStateCode(x.profile.state ?? ""),
    employerName: f16?.employer || employer?.name || "",
    employerTan: tan || employer?.tan || "",
    employerNature: employer?.nature ?? "",
    employerAddress: employer?.address ?? "",
    employerCity: employer?.city ?? "",
    employerStateCode: employer?.stateCode || itrStateCode(x.profile.state ?? ""),
    employerPin: String(employer?.pin ?? ""),
    bizCode: "09028",
    profCode: "16019_1",
  };
  const first = (year: string) =>
    x.returns.filter((r) => r.fy === year && r.filedOn).sort((a, b) => a.filedOn!.localeCompare(b.filedOn!))[0];
  const mine = first(fy);
  found.ack = mine?.ack ?? "";
  found.ackDate = mine?.filedOn ?? "";
  const get = (key: string) => typed[key] || found[key] || "";
  const declared = x.returns.filter((r) => r.fy === fy).reduce<FiledIncome>((all, r) => ({ ...r.income, ...all }), {});
  const row = (key: IncomeRow["key"], label: string, app: number, filed?: number): IncomeRow => ({
    key,
    label,
    app,
    filed,
    // Where the app has nothing yet, what the first return declared is the best figure there is.
    used: typed[key] ? num(typed[key]) : app > 0 ? app : (filed ?? 0),
  });
  const income = [
    row("inSalary", "Salary (gross)", data.input.salary, declared.salary),
    row("inSavings", "Savings interest", data.savingsInterest, declared.savings),
    row("inDeposit", "Deposit interest", data.depositInterest, declared.deposit),
    row("inDividends", "Dividend", data.dividends, declared.dividends),
    row("inOther", "Other income", data.receipts.other, declared.other),
  ];
  const revised = typed.revised ? typed.revised === "yes" : !!mine;
  return {
    get,
    original: revised ? { ack: get("ack"), date: get("ackDate") } : null,
    filedOn: Object.fromEntries(data.pastLosses.live.map((l) => [l.fy, typed[`filed:${l.fy}`] || first(l.fy)?.filedOn || ""])),
    banks: all.banks,
    income,
    dividendQuarters: data.dividends > 0 ? undefined : declared.dividendQuarters,
  };
}

const block = (rows: RealisedGain[], expenseRate = 0): GainBlock => {
  const sale = rows.reduce((n, g) => n + g.sellValue, 0);
  return { sale, cost: rows.reduce((n, g) => n + g.buyValue, 0), expenses: sale * expenseRate };
};
const byQ = (rows: RealisedGain[]) => byQuarter(rows, (g) => g.sellDate, (g) => g.gain);
const num = (v: string) => Number(v.replace(/[^0-9.]/g, "")) || 0;

/** Bank, account and yearly figures of the loans of one kind. */
function loanDetails(x: ItrExtras, kind: "home" | "education", fy: string, d: ItrDetails): LoanDetail[] {
  const end = `${Number(fy.slice(0, 4)) + 1}-03-31`;
  return x.loans
    .filter((v) => v.loan.kind === kind)
    .map((v) => ({
      lender: d.get(`lender:${v.loan.id}`) || v.loan.name,
      isBank: true,
      accountNo: d.get(`loanAc:${v.loan.id}`),
      date: v.loan.start_date,
      total: fromPaise(v.loan.principal_paise),
      outstanding: v.rows.filter((r) => r.date <= end).at(-1)?.balance ?? fromPaise(v.loan.principal_paise),
      interest: fySplit(v.rows, Number(fy.slice(0, 4))).interest,
    }))
    .filter((l) => l.interest > 0);
}

/** Every 80C payment, with the key under which its policy or account number is kept. */
export function proofs80C(x: ItrExtras, data: TaxData): { key: string; label: string; amount: number }[] {
  return [
    ...data.deductions
      .filter((r) => r.section === "80C")
      .map((r) => ({ key: `proof:${r.id}`, label: r.description || "80C payment", amount: fromPaise(Number(r.amount_paise)) })),
    { key: "proof:pf", label: "Provident fund", amount: data.pf },
    { key: "proof:home", label: "Home loan principal", amount: data.loanParts.homePrincipal },
  ].filter((r) => r.amount > 0);
}

export interface ItrChoices {
  fy: string;
  regime: "new" | "old";
  rows112A: Row112A[];
  /** Brokerage and other transfer costs as a share of the sale value. */
  expenseRate: number;
  banks: ItrBank[];
}

/** Puts everything together for the builders of ITR-1 to ITR-4. */
export function toItrInput(data: TaxData, x: ItrExtras, d: ItrDetails, c: ItrChoices): ItrInput {
  const i = data.input;
  const income = (key: IncomeRow["key"]) => d.income.find((r) => r.key === key)!.used;
  const name = (x.profile.full_name ?? "").trim().split(/\s+/);
  const of = (b: string, rows: RealisedGain[]) => rows.filter((g) => g.bucket === b);
  const stcg = of("STCG", data.realised);
  const stOther = [...of("STCG", data.otherRealised), ...x.debt.short];
  const ltOther = of("LTCG", data.otherRealised);
  const bonds = ltOther.filter((g) => data.kindOf(g.symbol) === "bond");
  const funds = [...ltOther.filter((g) => data.kindOf(g.symbol) !== "bond"), ...x.debt.long];
  const intraday = of("INTRADAY", data.realised);
  const losses = new Map<string, PastLoss>();
  for (const l of data.pastLosses.live) {
    const row = losses.get(l.fy) ?? { fy: l.fy, filedOn: d.filedOn[l.fy] || undefined, stcl: 0, ltcl: 0, speculative: 0, nonSpeculative: 0 };
    row[l.kind] += l.amount;
    losses.set(l.fy, row);
  }
  const businesses: PresumptiveBusiness[] = [];
  const cash = { biz: num(d.get("bizCash")), prof: num(d.get("profCash")) };
  if (data.receipts.business > 0 || cash.biz > 0)
    businesses.push({ section: "44AD", name: d.get("bizName") || "Business", code: d.get("bizCode"), digitalReceipts: data.receipts.business, cashReceipts: cash.biz, income: 0 });
  if (data.receipts.professional > 0 || cash.prof > 0)
    businesses.push({ section: "44ADA", name: d.get("profName") || "Profession", code: d.get("profCode"), digitalReceipts: data.receipts.professional, cashReceipts: cash.prof, income: 0 });
  const health = x.health.find((h) => h.policyNo);
  const hasFinancials = ["debtors", "creditors", "stock", "cash"].some((k) => d.get(k));

  return {
    filingDate: today(),
    regime: c.regime,
    person: {
      firstName: name.length > 1 ? name.slice(0, -1).join(" ") : "",
      lastName: name[name.length - 1] ?? "",
      pan: (x.profile.pan ?? "").toUpperCase(),
      dob: x.profile.date_of_birth ?? "",
      fatherName: d.get("fatherName"),
      flat: d.get("flat"),
      locality: d.get("locality"),
      city: d.get("city"),
      stateCode: d.get("stateCode"),
      pin: num(d.get("pin")),
      mobile: Number((x.profile.phone ?? "").replace(/\D/g, "").slice(-10)) || 0,
      email: x.email,
    },
    banks: c.banks,
    original: d.original ?? undefined,
    employer: income("inSalary") > 0
      ? {
          name: d.get("employerName"),
          tan: d.get("employerTan").toUpperCase(),
          nature: (d.get("employerNature") || "OTH") as ItrEmployer["nature"],
          address: d.get("employerAddress"),
          city: d.get("employerCity"),
          stateCode: d.get("employerStateCode"),
          pin: num(d.get("employerPin")) || undefined,
        }
      : undefined,
    salary: { gross: income("inSalary"), exempt: data.exemptAllowances, professionalTax: data.professionalTax, tds: data.tdsPaid, basic: x.basic, hra: x.hra },
    hraRent: num(d.get("rentPaid")) ? { rentPaid: num(d.get("rentPaid")), metro: d.get("metro") === "yes" } : undefined,
    interest: { savings: income("inSavings"), deposit: income("inDeposit"), taxRefund: data.refundInterest },
    otherIncome: income("inOther"),
    dividends: income("inDividends"),
    dividendQuarters: d.dividendQuarters ?? byQuarter(data.dividendRows, (r) => r.pay_date, (r) => r.gross),
    stcg: block(stcg, c.expenseRate),
    stcgQuarters: byQ(stcg),
    ltcgRows: c.rows112A,
    ltcgQuarters: byQ(of("LTCG", data.realised)),
    stOther: block(stOther),
    stOtherQuarters: byQ(stOther),
    ltFunds: block(funds),
    ltBonds: block(bonds),
    ltOtherQuarters: byQ([...funds, ...bonds]),
    rent: data.receipts.rent,
    rentedProperty: data.receipts.rent > 0
      ? { address: d.get("rentAddress"), city: d.get("rentCity"), stateCode: d.get("rentStateCode") || d.get("stateCode"), pin: num(d.get("rentPin")), tenant: d.get("tenant") }
      : undefined,
    homeLoans: loanDetails(x, "home", c.fy, d),
    homeLoanInterest: i.deductions?.homeLoanInterest ?? 0,
    deductions: {
      sec80C: i.deductions?.sec80C ?? 0,
      sec80CCD1B: i.deductions?.sec80CCD1B ?? 0,
      sec80D: i.deductions?.sec80D ?? 0,
      sec80E: i.deductions?.sec80E ?? 0,
    },
    proofs: {
      sec80C: proofs80C(x, data).map((r) => ({ id: d.get(r.key), amount: r.amount })),
      sec80D: [{ insurer: d.get("insurer") || health?.insurer || "", policyNo: d.get("policyNo") || health?.policyNo || "", amount: i.deductions?.sec80D ?? 0 }],
      pran: d.get("pran"),
      educationLoans: loanDetails(x, "education", c.fy, d),
      form10IEA: d.get("ieaAck") ? { ack: d.get("ieaAck"), date: d.get("ieaDate") } : undefined,
    },
    pastLosses: [...losses.values()],
    payments: x.payments,
    otherTds: data.tdsRows.map((r) => ({ ...r, tan: r.tan || d.get(`tan:${r.deductor}`).toUpperCase() || null })),
    trading: data.hasBusinessTrades
      ? {
          fnoTurnover: data.fnoTurnover,
          fnoNet: i.fnoIncome ?? 0,
          fnoCharges: data.charges.deductible.FUTURES + data.charges.deductible.OPTIONS,
          intradayTurnover: intraday.reduce((n, g) => n + Math.abs(g.sellValue - g.buyValue), 0),
          intradayNet: i.intradayIncome ?? 0,
        }
      : undefined,
    businesses,
    financials: hasFinancials
      ? { debtors: num(d.get("debtors")), creditors: num(d.get("creditors")), stock: num(d.get("stock")), cash: num(d.get("cash")) }
      : undefined,
  };
}
