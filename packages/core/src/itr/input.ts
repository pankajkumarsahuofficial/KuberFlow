import type { Row112A } from "../tax/itr";
import type { TdsRow } from "../tax/other-income";

/**
 * What the four ITR builders for AY 2026-27 (FY 2025-26) take. All amounts are rupees for the whole year.
 * Optional details that are left out are never guessed: the builder lists them under `missing`.
 */
export interface ItrPerson {
  firstName: string;
  middleName?: string;
  lastName: string;
  pan: string;
  dob: string; // YYYY-MM-DD
  fatherName: string;
  flat: string;
  locality: string;
  city: string;
  stateCode: string; // ITR state code, e.g. "33" Chhattisgarh
  pin: number;
  mobile: number;
  email: string;
  aadhaar?: string;
}
export interface ItrBank {
  ifsc: string;
  bankName: string;
  accountNo: string;
  type: "SB" | "CA";
  /** The refund goes here. When no account is marked, the first one is used. */
  refund?: boolean;
}
export interface ItrEmployer {
  name: string;
  tan: string;
  nature: "CGOV" | "SGOV" | "PSU" | "PE" | "PESG" | "PEPS" | "PEO" | "OTH";
  address: string;
  city: string;
  stateCode: string;
  pin?: number;
}
export interface TaxPaymentRow {
  bsr: string;
  date: string;
  challan: number;
  amount: number;
}
/** Gold, silver, overseas and debt funds, and bonds: one block of sales. */
export interface GainBlock {
  sale: number;
  cost: number;
  expenses: number;
}
export interface LoanDetail {
  lender: string;
  isBank: boolean;
  accountNo: string;
  date: string;
  total: number;
  outstanding: number;
  interest: number;
}
export interface PropertyDetail {
  address: string;
  city: string;
  stateCode: string;
  pin: number;
}
/** A loss of an earlier year that can still be used, with the date that year's return was filed. */
export interface PastLoss {
  fy: string;
  filedOn?: string;
  stcl: number;
  ltcl: number;
  speculative: number;
  nonSpeculative: number;
}
/** One presumptive business or profession (sec 44AD or 44ADA). */
export interface PresumptiveBusiness {
  section: "44AD" | "44ADA";
  name: string;
  /** Business code from the ITR list, e.g. 09028 (other retail trade) or 16019_1 (other profession). */
  code: string;
  /** Turnover or gross receipts received by bank, UPI or other digital modes. */
  digitalReceipts: number;
  /** Turnover or gross receipts received in cash. */
  cashReceipts: number;
  /** Income declared; raised to the legal minimum (6%/8% for 44AD, 50% for 44ADA) when lower. */
  income: number;
}
export interface TradingBusiness {
  /** F&O turnover (sum of absolute profit and loss per trade). */
  fnoTurnover: number;
  /** F&O profit or loss after charges. */
  fnoNet: number;
  fnoCharges: number;
  intradayTurnover: number;
  /** Intraday profit or loss after charges. */
  intradayNet: number;
}
/** What the no-books part of the balance sheet asks for, on 31 March. */
export interface FinancialParticulars {
  debtors: number;
  creditors: number;
  stock: number;
  cash: number;
}

export interface ItrInput {
  filingDate: string; // YYYY-MM-DD
  regime: "new" | "old";
  person: ItrPerson;
  /** Every savings or current account held in the year; the return must list them all. */
  banks: ItrBank[];
  /** Set when a return for this year was already filed and this one corrects it (section 139(5)). */
  original?: { ack: string; date: string };
  employer?: ItrEmployer;
  salary: {
    gross: number;
    /** Exempt allowances the employer allowed. Used only in the old regime. */
    exempt: number;
    professionalTax: number;
    tds: number;
    /** Split of the salary, from payslips. What is left of `gross` goes under other allowances. */
    basic?: number;
    hra?: number;
  };
  /** Rent paid, to work out the HRA exemption (old regime). */
  hraRent?: { rentPaid: number; metro: boolean };
  /** `taxRefund` is part of `deposit`, not extra. */
  interest: { savings: number; deposit: number; taxRefund?: number };
  /** Taxable income that is neither interest nor dividend, such as commission. */
  otherIncome?: number;
  dividends: number;
  dividendQuarters: number[];
  /** Shares and equity funds sold within a year (section 111A). */
  stcg: GainBlock;
  stcgQuarters: number[];
  /** Section 112A sales, one row per share. */
  ltcgRows: Row112A[];
  ltcgQuarters: number[];
  /** Short-term sales taxed at slab rates: gold, silver, overseas funds, bonds, and debt funds (sec 50AA). */
  stOther?: GainBlock;
  stOtherQuarters?: number[];
  /** Long-term sales under section 112: units of funds and ETFs, and listed bonds. */
  ltFunds?: GainBlock;
  ltBonds?: GainBlock;
  ltOtherQuarters?: number[];
  /** Rent received in the year, before the 30% deduction. */
  rent: number;
  rentedProperty?: PropertyDetail & { tenant: string };
  /** Interest on the loan for the house the person lives in (old regime only). */
  homeLoans?: LoanDetail[];
  homeLoanInterest: number;
  deductions: {
    sec80C: number;
    sec80CCD1B: number;
    sec80D: number;
    sec80E: number;
  };
  proofs?: {
    /** Policy or account number of each 80C payment. */
    sec80C?: { id: string; amount: number }[];
    /** Health policies of the person's own family. */
    sec80D?: { insurer: string; policyNo: string; amount: number }[];
    pran?: string;
    educationLoans?: LoanDetail[];
    form10IEA?: { ack: string; date: string };
  };
  pastLosses: PastLoss[];
  payments: TaxPaymentRow[];
  otherTds: TdsRow[];
  trading?: TradingBusiness;
  businesses?: PresumptiveBusiness[];
  financials?: FinancialParticulars;
}

export type ItrFormName = "ITR-1" | "ITR-2" | "ITR-3" | "ITR-4";

export interface ItrOutput {
  json: unknown;
  /** The law or the form does not allow this return as it is. The file must not be used. */
  stop: string[];
  /** Details the portal insists on, which are not known yet. */
  missing: string[];
  /** Good to know before filing. */
  warnings: string[];
  figures: import("./figures").ItrFigures;
}

export const int = (n: number) => {
  const r = Math.round(Number.isFinite(n) ? n : 0);
  return r === 0 ? 0 : r; // no -0 in the file
};
export const pos = (n: number) => Math.max(0, int(n));
export const sum = <T>(rows: T[], of: (r: T) => number) =>
  rows.reduce((n, r) => n + of(r), 0);

/** Smallest income the law allows for a presumptive business. */
export function presumptiveMinimum(b: PresumptiveBusiness): number {
  if (b.section === "44ADA")
    return Math.ceil((pos(b.digitalReceipts) + pos(b.cashReceipts)) * 0.5);
  return (
    Math.ceil((pos(b.digitalReceipts) * 6) / 100) +
    Math.ceil((pos(b.cashReceipts) * 8) / 100)
  );
}
export const presumptiveIncome = (b: PresumptiveBusiness) =>
  Math.max(pos(b.income), presumptiveMinimum(b));

export const TAN = /^[A-Z]{4}[0-9]{5}[A-Z]$/;
export const inr = (n: number) => `₹${int(n).toLocaleString("en-IN")}`;
