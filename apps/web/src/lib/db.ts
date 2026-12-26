"use client";

import { dueDates, isDebtFund, otherFund, type Frequency, type OtherFund } from "@kuberflow/core";
import { createClient } from "@/lib/supabase/client";

export type AccountKind = "cash" | "bank" | "upi" | "credit_card" | "demat" | "wallet" | "loan";
export type TxnKind = "income" | "expense" | "transfer";

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  opening_balance_paise: number;
  archived: boolean;
}
export interface Category {
  id: string;
  name: string;
  kind: "income" | "expense";
  monthly_budget_paise: number | null;
}
export interface Txn {
  id: string;
  account_id: string;
  category_id: string | null;
  kind: TxnKind;
  amount_paise: number;
  txn_date: string;
  note: string | null;
  transfer_account_id: string | null;
}
export interface RecurringRule {
  id: string;
  account_id: string;
  category_id: string | null;
  kind: "income" | "expense";
  amount_paise: number;
  note: string | null;
  frequency: Frequency;
  next_date: string;
  active: boolean;
}

export const ACCOUNT_LABEL: Record<AccountKind, string> = {
  cash: "Cash",
  bank: "Bank",
  upi: "UPI wallet",
  credit_card: "Credit card",
  demat: "Demat / broker",
  wallet: "Wallet",
  loan: "Loan",
};

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const db = () => createClient();

let asking: Promise<string> | null = null;
/** Calls made at the same time share one request: Supabase answers them one after another, which made pages that open many files slow. */
export function userId(): Promise<string> {
  asking ??= (async () => {
    const { data } = await db().auth.getUser();
    if (!data.user) throw new Error("Not signed in");
    return data.user.id;
  })().finally(() => {
    asking = null;
  });
  return asking;
}

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export const listAccounts = async () =>
  must(await db().from("accounts").select("*").eq("archived", false).order("created_at")) as Account[];

export const listCategories = async () =>
  must(await db().from("categories").select("*").order("name")) as Category[];

/** Every entry in the period, newest first. Reads in pages because the API returns at most 1000 rows a call. */
export const listTxns = async (from?: string, to?: string) => {
  const out: Txn[] = [];
  for (let at = 0; ; at += 1000) {
    let q = db().from("transactions").select("*").order("txn_date", { ascending: false }).order("created_at", { ascending: false }).order("id");
    if (from) q = q.gte("txn_date", from);
    if (to) q = q.lte("txn_date", to);
    const page = must(await q.range(at, at + 999)) as Txn[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
};

/** Balance per account = opening + income - expense - transfers out + transfers in. Credit cards and loans go negative. */
export function balances(accounts: Account[], txns: Txn[]) {
  const b = new Map(accounts.map((a) => [a.id, a.opening_balance_paise]));
  for (const t of txns) {
    const sign = t.kind === "income" ? 1 : -1;
    b.set(t.account_id, (b.get(t.account_id) ?? 0) + sign * t.amount_paise);
    if (t.kind === "transfer" && t.transfer_account_id)
      b.set(t.transfer_account_id, (b.get(t.transfer_account_id) ?? 0) + t.amount_paise);
  }
  return b;
}

/** Turns due recurring rules into transactions (once per due date) and moves each rule's next date forward. */
export async function applyDueRecurring(): Promise<number> {
  const uid = await userId();
  const rules = must(
    await db().from("recurring_rules").select("*").eq("active", true).lte("next_date", today()),
  ) as RecurringRule[];
  let created = 0;
  for (const r of rules) {
    const { dates, next } = dueDates(r.next_date, r.frequency, today());
    if (!dates.length) continue;
    // Move the rule first so a second tab cannot create the same entries.
    const moved = must(
      await db().from("recurring_rules").update({ next_date: next }).eq("id", r.id).eq("next_date", r.next_date).select("id"),
    ) as { id: string }[];
    if (!moved.length) continue;
    must(
      await db().from("transactions").insert(
        dates.map((d) => ({
          user_id: uid,
          account_id: r.account_id,
          category_id: r.category_id,
          kind: r.kind,
          amount_paise: r.amount_paise,
          txn_date: d,
          note: r.note,
          recurring_rule_id: r.id,
        })),
      ),
    );
    created += dates.length;
  }
  return created;
}

export interface TradeRec {
  id: string;
  broker: string;
  segment: "EQ" | "FO" | "MF";
  symbol: string;
  isin: string | null;
  trade_date: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  broker_trade_id: string | null;
}

/** All trades of the user, oldest first. Reads in pages because the API returns at most 1000 rows a call. */
export async function listTrades(): Promise<TradeRec[]> {
  const out: TradeRec[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db()
      .from("trades")
      .select("id,broker,segment,symbol,isin,trade_date,side,qty,price,broker_trade_id")
      .order("trade_date")
      .order("id") // Same-day trades keep one order, so no row repeats or goes missing between pages.
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as TradeRec[]).map((t) => ({ ...t, qty: Number(t.qty), price: Number(t.price) })));
    if (!data || data.length < 1000) return out;
  }
}

/** Indian financial year of a date: "2026-05-01" -> "2026-27". */
export function fyOf(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const start = Number(iso.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Everything that is not a debt fund. Gold, silver and overseas funds are taken out later, with otherFundKinds. */
export const isEquityLike = (t: TradeRec) => t.segment === "EQ" || (t.segment === "MF" && !isDebtFund(t.symbol));
/** Gold, silver and overseas funds among the trades, looked up by ISIN or name as in the gains reports. */
export function otherFundKinds(trades: TradeRec[]): (key: string) => OtherFund | null {
  const kinds = new Map<string, OtherFund>();
  for (const t of trades) {
    const k = isDebtMf(t) ? null : otherFund(t.symbol, t.segment, t.isin ?? "");
    if (k) kinds.set(t.isin || t.symbol, k);
  }
  return (key) => kinds.get(key) ?? null;
}
/** Debt mutual funds: every gain is taxed at slab rate. */
export const isDebtMf = (t: TradeRec) => t.segment === "MF" && isDebtFund(t.symbol);
