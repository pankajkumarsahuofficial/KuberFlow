"use client";

import { fromPaise, schedule, type LoanTerms, type ScheduleRow } from "@kuberflow/core";
import { db } from "@/lib/db";

export type LoanKind = "home" | "car" | "personal" | "education" | "other";
export const LOAN_KINDS: [LoanKind, string][] = [
  ["home", "Home loan"],
  ["car", "Car loan"],
  ["personal", "Personal loan"],
  ["education", "Education loan"],
  ["other", "Other loan"],
];

export interface Loan {
  id: string;
  name: string;
  kind: LoanKind;
  principal_paise: number;
  rate: number;
  months: number;
  start_date: string;
  self_occupied: boolean;
  closed: boolean;
}
export interface Prepayment {
  id: string;
  loan_id: string;
  paid_on: string;
  amount_paise: number;
}
export interface LoanView {
  loan: Loan;
  terms: LoanTerms;
  rows: ScheduleRow[];
  prepayments: Prepayment[];
}

/** Missing table (database not updated yet) is treated as "no loans". */
const missing = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205");

export async function loadLoans(): Promise<{ views: LoanView[]; ready: boolean }> {
  const [l, p] = await Promise.all([
    db().from("loans").select("*").order("created_at"),
    db().from("loan_prepayments").select("*").order("paid_on"),
  ]);
  if (missing(l.error) || missing(p.error)) return { views: [], ready: false };
  if (l.error) throw new Error(l.error.message);
  if (p.error) throw new Error(p.error.message);
  const pre = (p.data ?? []) as Prepayment[];
  const views = ((l.data ?? []) as Loan[]).map((raw) => {
    const loan = { ...raw, rate: Number(raw.rate), principal_paise: Number(raw.principal_paise) };
    const terms: LoanTerms = { principal: fromPaise(loan.principal_paise), rate: loan.rate, months: loan.months, start: loan.start_date };
    const mine = pre.filter((x) => x.loan_id === loan.id);
    // A prepayment counts with the first EMI on or after the day it was paid.
    const plain = schedule(terms);
    const extra: Record<number, number> = {};
    for (const x of mine) {
      const n = plain.find((r) => r.date >= x.paid_on)?.n ?? plain.length;
      extra[n] = (extra[n] ?? 0) + fromPaise(Number(x.amount_paise));
    }
    return { loan, terms, rows: schedule(terms, extra), prepayments: mine };
  });
  return { views, ready: true };
}
