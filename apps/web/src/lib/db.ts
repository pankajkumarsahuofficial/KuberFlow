"use client";

import { dueDates, type Frequency } from "@kuberflow/core";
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

export async function userId(): Promise<string> {
  const { data } = await db().auth.getUser();
  if (!data.user) throw new Error("Not signed in");
  return data.user.id;
}

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export const listAccounts = async () =>
  must(await db().from("accounts").select("*").eq("archived", false).order("created_at")) as Account[];

export const listCategories = async () =>
  must(await db().from("categories").select("*").order("name")) as Category[];

export const listTxns = async (from?: string, to?: string) => {
  let q = db().from("transactions").select("*").order("txn_date", { ascending: false }).order("created_at", { ascending: false });
  if (from) q = q.gte("txn_date", from);
  if (to) q = q.lte("txn_date", to);
  return must(await q.limit(2000)) as Txn[];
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
