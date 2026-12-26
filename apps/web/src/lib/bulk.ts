"use client";

import { ASSET_KINDS, LOSS_KINDS, bulkKey, toPaise, tradeFingerprint, type BulkColumn, type BulkRow } from "@kuberflow/core";
import { ACCOUNT_LABEL, db, fyOf, today, userId, type Account, type AccountKind, type Category } from "@/lib/db";
import { LOAN_KINDS } from "@/lib/loans";
import { SECTIONS } from "@/lib/tax-data";

/** Settings for the BulkUpload panel on each page. */
export interface BulkConfig {
  title: string;
  fileName: string;
  columns: BulkColumn[];
  keyOf: (r: BulkRow) => string;
  existingKeys: () => Promise<string[]>;
  save: (rows: BulkRow[]) => Promise<void>;
  note?: string;
}

/** Reads every row of a table (Supabase returns at most 1000 at a time). */
async function all<T>(table: string, cols: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db().from(table).select(cols).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

async function insertAll(table: string, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db().from(table).insert(rows.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
}

const p = (n: number) => n / 100;
const s = (v: BulkRow[string]) => (v === null ? null : String(v));
const n = (v: BulkRow[string]) => (v === null ? 0 : Number(v));
const fromLabel = <K extends string>(list: readonly (readonly [K, string, ...unknown[]])[], label: BulkRow[string]) =>
  list.find(([, l]) => l === label)?.[0] as K;
const labelOf = <K extends string>(list: readonly (readonly [K, string, ...unknown[]])[], key: string) => list.find(([k]) => k === key)?.[1] ?? key;
const fyChoices = () => {
  const y = Number(fyOf(today()).slice(0, 4));
  return Array.from({ length: 9 }, (_, i) => `${y - i}-${String((y - i + 1) % 100).padStart(2, "0")}`);
};
const KIND_LABELS = Object.entries(ACCOUNT_LABEL) as [AccountKind, string][];

/** Categories by name; missing ones are created. */
async function categoryIds(names: { name: string; kind: "income" | "expense" }[]): Promise<Map<string, string>> {
  const cats = await all<Category>("categories", "id,name,kind");
  const key = (name: string, kind: string) => `${kind}|${name.trim().toLowerCase()}`;
  const map = new Map(cats.map((c) => [key(c.name, c.kind), c.id]));
  const uid = await userId();
  const missing = [...new Map(names.filter((x) => !map.has(key(x.name, x.kind))).map((x) => [key(x.name, x.kind), x])).values()];
  if (missing.length) {
    const { data, error } = await db()
      .from("categories")
      .insert(missing.map((x) => ({ user_id: uid, name: x.name.trim(), kind: x.kind })))
      .select("id,name,kind");
    if (error) throw new Error(error.message);
    for (const c of data ?? []) map.set(key(c.name, c.kind), c.id);
  }
  return map;
}

export function transactionsBulk(accounts: Account[]): BulkConfig {
  const byName = new Map(accounts.map((a) => [a.name, a.id]));
  return {
    title: "Bulk upload income and expenses",
    fileName: "kuberfloww-transactions",
    columns: [
      { key: "date", label: "Date", type: "date", required: true, example: "13-12-2026" },
      { key: "account", label: "Account", type: "choice", choices: accounts.map((a) => a.name), required: true, example: accounts[0]?.name ?? "Cash" },
      { key: "kind", label: "Type", type: "choice", choices: ["Expense", "Income"], required: true, example: "Expense" },
      { key: "amount", label: "Amount (₹)", type: "number", required: true, example: "250" },
      { key: "category", label: "Category", type: "text", example: "Food" },
      { key: "note", label: "Note", type: "text", example: "Lunch" },
    ],
    note: "Account must match an account name on the Accounts page. New category names are created for you. For bank statements, use the Data page instead.",
    keyOf: (r) => bulkKey(r.date, byName.get(String(r.account)) ?? r.account, String(r.kind).toLowerCase(), r.amount, r.note),
    existingKeys: async () =>
      (await all<{ txn_date: string; account_id: string; kind: string; amount_paise: number; note: string | null }>(
        "transactions",
        "txn_date,account_id,kind,amount_paise,note",
      )).map((t) => bulkKey(t.txn_date, t.account_id, t.kind, p(Number(t.amount_paise)), t.note)),
    save: async (rows) => {
      const kindOf = (r: BulkRow) => (r.kind === "Income" ? "income" : "expense") as "income" | "expense";
      const cats = await categoryIds(rows.filter((r) => r.category).map((r) => ({ name: String(r.category), kind: kindOf(r) })));
      const uid = await userId();
      await insertAll(
        "transactions",
        rows.map((r) => ({
          user_id: uid,
          account_id: byName.get(String(r.account)),
          kind: kindOf(r),
          amount_paise: toPaise(n(r.amount)),
          txn_date: r.date,
          category_id: r.category ? (cats.get(`${kindOf(r)}|${String(r.category).trim().toLowerCase()}`) ?? null) : null,
          note: s(r.note),
        })),
      );
    },
  };
}

export function accountsBulk(): BulkConfig {
  return {
    title: "Bulk upload accounts",
    fileName: "kuberfloww-accounts",
    columns: [
      { key: "name", label: "Name", type: "text", required: true, example: "SBI savings" },
      { key: "kind", label: "Type", type: "choice", choices: KIND_LABELS.map(([, l]) => l), required: true, example: "Bank" },
      { key: "opening", label: "Opening balance (₹)", type: "number", allowZero: true, example: "10000" },
    ],
    keyOf: (r) => bulkKey(r.name),
    existingKeys: async () => (await all<{ name: string }>("accounts", "name")).map((a) => bulkKey(a.name)),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "accounts",
        rows.map((r) => ({ user_id: uid, name: String(r.name).trim(), kind: fromLabel(KIND_LABELS, r.kind), opening_balance_paise: toPaise(n(r.opening)) })),
      );
    },
  };
}

export function budgetsBulk(): BulkConfig {
  return {
    title: "Bulk upload categories and monthly budgets",
    fileName: "kuberfloww-budgets",
    columns: [
      { key: "name", label: "Category", type: "text", required: true, example: "Groceries" },
      { key: "kind", label: "Type", type: "choice", choices: ["Expense", "Income"], example: "Expense" },
      { key: "budget", label: "Monthly budget (₹)", type: "number", example: "8000" },
    ],
    note: "A category that already exists is skipped; change its budget on this page.",
    keyOf: (r) => bulkKey(r.kind === "Income" ? "income" : "expense", r.name),
    existingKeys: async () => (await all<{ name: string; kind: string }>("categories", "name,kind")).map((c) => bulkKey(c.kind, c.name)),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "categories",
        rows.map((r) => ({
          user_id: uid,
          name: String(r.name).trim(),
          kind: r.kind === "Income" ? "income" : "expense",
          monthly_budget_paise: r.budget === null ? null : toPaise(n(r.budget)),
        })),
      );
    },
  };
}

export function recurringBulk(accounts: Account[]): BulkConfig {
  const byName = new Map(accounts.map((a) => [a.name, a.id]));
  const FREQ = ["Daily", "Weekly", "Monthly", "Yearly"];
  return {
    title: "Bulk upload recurring entries",
    fileName: "kuberfloww-recurring",
    columns: [
      { key: "kind", label: "Type", type: "choice", choices: ["Expense", "Income"], required: true, example: "Expense" },
      { key: "amount", label: "Amount (₹)", type: "number", required: true, example: "799" },
      { key: "account", label: "Account", type: "choice", choices: accounts.map((a) => a.name), required: true, example: accounts[0]?.name ?? "Cash" },
      { key: "frequency", label: "Repeats", type: "choice", choices: FREQ, required: true, example: "Monthly" },
      { key: "next", label: "Next date", type: "date", required: true, example: "01-01-2027" },
      { key: "category", label: "Category", type: "text", example: "Subscriptions" },
      { key: "note", label: "Note", type: "text", example: "Mobile recharge" },
    ],
    keyOf: (r) => bulkKey(String(r.kind).toLowerCase(), r.amount, byName.get(String(r.account)) ?? r.account, String(r.frequency).toLowerCase(), r.note),
    existingKeys: async () =>
      (await all<{ kind: string; amount_paise: number; account_id: string; frequency: string; note: string | null }>(
        "recurring_rules",
        "kind,amount_paise,account_id,frequency,note",
      )).map((x) => bulkKey(x.kind, p(Number(x.amount_paise)), x.account_id, x.frequency, x.note)),
    save: async (rows) => {
      const kindOf = (r: BulkRow) => (r.kind === "Income" ? "income" : "expense") as "income" | "expense";
      const cats = await categoryIds(rows.filter((r) => r.category).map((r) => ({ name: String(r.category), kind: kindOf(r) })));
      const uid = await userId();
      await insertAll(
        "recurring_rules",
        rows.map((r) => ({
          user_id: uid,
          kind: kindOf(r),
          amount_paise: toPaise(n(r.amount)),
          account_id: byName.get(String(r.account)),
          category_id: r.category ? (cats.get(`${kindOf(r)}|${String(r.category).trim().toLowerCase()}`) ?? null) : null,
          frequency: String(r.frequency).toLowerCase(),
          next_date: r.next,
          note: s(r.note),
        })),
      );
    },
  };
}

const SALARY_COLS: [string, string][] = [
  ["basic_paise", "Basic (₹)"],
  ["hra_paise", "HRA (₹)"],
  ["special_allowance_paise", "Special allowance (₹)"],
  ["other_earnings_paise", "Other earnings (₹)"],
  ["pf_employee_paise", "PF employee (₹)"],
  ["professional_tax_paise", "Professional tax (₹)"],
  ["tds_paise", "TDS (₹)"],
];

export function salaryBulk(): BulkConfig {
  const ex = ["40000", "16000", "20000", "0", "4800", "200", "3500"];
  return {
    title: "Bulk upload payslips",
    fileName: "kuberfloww-payslips",
    columns: [
      { key: "month", label: "Month", type: "month", required: true, example: "04-2026" },
      ...SALARY_COLS.map(([k, l], i) => ({ key: k, label: l, type: "number" as const, allowZero: true, example: ex[i]! })),
    ],
    note: "One row per month. A month that already has a payslip is skipped; edit it on this page.",
    keyOf: (r) => bulkKey(r.month),
    existingKeys: async () => (await all<{ month: string }>("payslips", "month")).map((x) => bulkKey(x.month.slice(0, 7))),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "payslips",
        rows.map((r) => {
          const v = Object.fromEntries(SALARY_COLS.map(([k]) => [k, toPaise(n(r[k]))]));
          const gross = v.basic_paise! + v.hra_paise! + v.special_allowance_paise! + v.other_earnings_paise!;
          const ded = v.pf_employee_paise! + v.professional_tax_paise! + v.tds_paise!;
          return { user_id: uid, month: `${r.month}-01`, ...v, net_pay_paise: gross - ded };
        }),
      );
    },
  };
}

export function dividendsBulk(): BulkConfig {
  return {
    title: "Bulk upload dividends",
    fileName: "kuberfloww-dividends",
    columns: [
      { key: "symbol", label: "Company or symbol", type: "text", required: true, example: "INFY" },
      { key: "date", label: "Paid on", type: "date", required: true, example: "25-10-2026" },
      { key: "gross", label: "Gross amount (₹)", type: "number", required: true, example: "1800" },
      { key: "tds", label: "TDS (₹)", type: "number", allowZero: true, example: "180" },
    ],
    keyOf: (r) => bulkKey(String(r.symbol).toUpperCase(), r.date, r.gross),
    existingKeys: async () =>
      (await all<{ symbol: string; pay_date: string; gross_paise: number }>("dividends", "symbol,pay_date,gross_paise")).map((d) =>
        bulkKey(d.symbol, d.pay_date, p(Number(d.gross_paise))),
      ),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "dividends",
        rows.map((r) => ({ user_id: uid, symbol: String(r.symbol).trim().toUpperCase(), pay_date: r.date, gross_paise: toPaise(n(r.gross)), tds_paise: toPaise(n(r.tds)) })),
      );
    },
  };
}

export function goalsBulk(): BulkConfig {
  return {
    title: "Bulk upload goals",
    fileName: "kuberfloww-goals",
    columns: [
      { key: "name", label: "Goal", type: "text", required: true, example: "Emergency fund" },
      { key: "target", label: "Target amount (₹)", type: "number", required: true, example: "300000" },
      { key: "saved", label: "Saved so far (₹)", type: "number", allowZero: true, example: "50000" },
      { key: "date", label: "Target date", type: "date", example: "31-03-2028" },
    ],
    keyOf: (r) => bulkKey(r.name),
    existingKeys: async () => (await all<{ name: string }>("goals", "name")).map((g) => bulkKey(g.name)),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "goals",
        rows.map((r) => ({ user_id: uid, name: String(r.name).trim(), target_paise: toPaise(n(r.target)), saved_paise: toPaise(n(r.saved)), target_date: r.date })),
      );
    },
  };
}

export function loansBulk(): BulkConfig {
  return {
    title: "Bulk upload loans",
    fileName: "kuberfloww-loans",
    columns: [
      { key: "name", label: "Loan name", type: "text", required: true, example: "SBI home loan" },
      { key: "kind", label: "Type", type: "choice", choices: LOAN_KINDS.map(([, l]) => l), required: true, example: "Home loan" },
      { key: "amount", label: "Loan amount (₹)", type: "number", required: true, example: "2500000" },
      { key: "rate", label: "Interest rate (% a year)", type: "number", required: true, example: "8.5" },
      { key: "years", label: "Tenure (years)", type: "number", required: true, example: "20" },
      { key: "start", label: "First EMI date", type: "date", required: true, example: "05-05-2024" },
      { key: "self", label: "Self-occupied house", type: "choice", choices: ["Yes", "No"], example: "Yes" },
    ],
    keyOf: (r) => bulkKey(r.name),
    existingKeys: async () => (await all<{ name: string }>("loans", "name")).map((l) => bulkKey(l.name)),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "loans",
        rows.map((r) => ({
          user_id: uid,
          name: String(r.name).trim(),
          kind: fromLabel(LOAN_KINDS, r.kind),
          principal_paise: toPaise(n(r.amount)),
          rate: n(r.rate),
          months: Math.round(n(r.years) * 12),
          start_date: r.start,
          self_occupied: r.self !== "No",
        })),
      );
    },
  };
}

export function lossesBulk(): BulkConfig {
  return {
    title: "Bulk upload earlier years' losses",
    fileName: "kuberfloww-losses",
    columns: [
      { key: "fy", label: "Financial year", type: "choice", choices: fyChoices(), required: true, example: fyChoices()[1]! },
      { key: "kind", label: "Loss type", type: "choice", choices: LOSS_KINDS.map(([, l]) => l), required: true, example: LOSS_KINDS[0]![1] },
      { key: "amount", label: "Amount still to set off (₹)", type: "number", required: true, example: "25000" },
      { key: "note", label: "Note", type: "text", example: "From ITR 2025-26" },
    ],
    keyOf: (r) => bulkKey(r.fy, fromLabel(LOSS_KINDS, r.kind), r.amount),
    existingKeys: async () =>
      (await all<{ fy: string; kind: string; amount_paise: number }>("past_losses", "fy,kind,amount_paise")).map((x) => bulkKey(x.fy, x.kind, p(Number(x.amount_paise)))),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "past_losses",
        rows.map((r) => ({ user_id: uid, fy: r.fy, kind: fromLabel(LOSS_KINDS, r.kind), amount_paise: toPaise(n(r.amount)), note: s(r.note) })),
      );
    },
  };
}

export function deductionsBulk(): BulkConfig {
  return {
    title: "Bulk upload deductions (80C, 80D and others)",
    fileName: "kuberfloww-deductions",
    columns: [
      { key: "fy", label: "Financial year", type: "choice", choices: fyChoices(), required: true, example: fyChoices()[0]! },
      { key: "section", label: "Section", type: "choice", choices: SECTIONS.map(([k]) => k), required: true, example: "80C" },
      { key: "amount", label: "Amount (₹)", type: "number", required: true, example: "150000" },
      { key: "description", label: "Description", type: "text", example: "PPF" },
    ],
    note: `Sections: ${SECTIONS.map(([k, l]) => `${k} = ${l}`).join("; ")}.`,
    keyOf: (r) => bulkKey(r.fy, r.section, r.amount, r.description),
    existingKeys: async () =>
      (await all<{ tax_year: string; section: string; amount_paise: number; description: string | null }>(
        "tax_deductions",
        "tax_year,section,amount_paise,description",
      )).map((d) => bulkKey(d.tax_year, d.section, p(Number(d.amount_paise)), d.description)),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "tax_deductions",
        rows.map((r) => ({ user_id: uid, tax_year: r.fy, section: r.section, amount_paise: toPaise(n(r.amount)), description: s(r.description) })),
      );
    },
  };
}

export function taxPaymentsBulk(): BulkConfig {
  return {
    title: "Bulk upload advance / self-assessment tax paid",
    fileName: "kuberfloww-tax-paid",
    columns: [
      { key: "date", label: "Paid on", type: "date", required: true, example: "15-09-2026" },
      { key: "amount", label: "Amount (₹)", type: "number", required: true, example: "12000" },
      { key: "kind", label: "Type", type: "choice", choices: ["Advance tax", "Self-assessment tax"], example: "Advance tax" },
      { key: "challan", label: "Challan / CIN", type: "text", example: "" },
    ],
    note: "The financial year is worked out from the date paid.",
    keyOf: (r) => bulkKey(r.date, r.amount),
    existingKeys: async () =>
      (await all<{ paid_on: string; amount_paise: number }>("tax_payments", "paid_on,amount_paise")).map((x) => bulkKey(x.paid_on, p(Number(x.amount_paise)))),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "tax_payments",
        rows.map((r) => ({
          user_id: uid,
          fy: fyOf(String(r.date)),
          paid_on: r.date,
          amount_paise: toPaise(n(r.amount)),
          kind: r.kind === "Self-assessment tax" ? "self_assessment" : "advance",
          challan: s(r.challan),
        })),
      );
    },
  };
}

export { labelOf };

const BROKER_CHOICES: [string, string][] = [
  ["upstox", "Upstox"],
  ["zerodha", "Zerodha"],
  ["groww", "Groww"],
  ["kotak", "Kotak Neo"],
  ["other", "Other"],
];
const SEGMENTS: ["EQ" | "FO" | "MF", string][] = [
  ["EQ", "Shares"],
  ["FO", "F&O"],
  ["MF", "Mutual fund"],
];

/** Trades and opening holdings (enter a holding as a BUY on its purchase date). */
export function tradesBulk(): BulkConfig {
  const fp = (r: BulkRow) =>
    tradeFingerprint({ date: String(r.date), symbol: String(r.symbol).trim(), isin: s(r.isin)?.trim() || null, side: r.side === "Sell" ? "SELL" : "BUY", qty: n(r.qty), price: n(r.price) });
  return {
    title: "Bulk upload trades or holdings",
    fileName: "kuberfloww-trades",
    columns: [
      { key: "date", label: "Date", type: "date", required: true, example: "15-06-2025" },
      { key: "broker", label: "Broker", type: "choice", choices: BROKER_CHOICES.map(([, l]) => l), required: true, example: "Zerodha" },
      { key: "segment", label: "Type", type: "choice", choices: SEGMENTS.map(([, l]) => l), required: true, example: "Shares" },
      { key: "symbol", label: "Symbol or fund name", type: "text", required: true, example: "INFY" },
      { key: "isin", label: "ISIN", type: "text", example: "INE009A01021" },
      { key: "side", label: "Buy or sell", type: "choice", choices: ["Buy", "Sell"], required: true, example: "Buy" },
      { key: "qty", label: "Quantity or units", type: "number", required: true, example: "10" },
      { key: "price", label: "Price per share or NAV (₹)", type: "number", required: true, example: "1450.50" },
    ],
    note: "To add shares or funds you already hold, enter each as a Buy on the date you bought it. Trades already imported from a broker file or connection are skipped.",
    keyOf: fp,
    existingKeys: async () =>
      (await all<{ trade_date: string; symbol: string; isin: string | null; side: string; qty: number; price: number }>(
        "trades",
        "trade_date,symbol,isin,side,qty,price",
      )).map((t) => tradeFingerprint({ date: t.trade_date, symbol: t.symbol, isin: t.isin, side: t.side, qty: Number(t.qty), price: Number(t.price) })),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "trades",
        rows.map((r) => ({
          user_id: uid,
          broker: fromLabel(BROKER_CHOICES, r.broker),
          segment: fromLabel(SEGMENTS, r.segment),
          symbol: String(r.symbol).trim().toUpperCase(),
          isin: s(r.isin)?.trim().toUpperCase() || null,
          trade_date: r.date,
          side: r.side === "Sell" ? "SELL" : "BUY",
          qty: n(r.qty),
          price: n(r.price),
        })),
      );
    },
  };
}

export { BROKER_CHOICES, SEGMENTS };

export const REBALANCE_ACTIONS: [string, string][] = [
  ["buy", "Buy"],
  ["sell", "Sell"],
  ["switch", "Switch"],
  ["start_sip", "Start SIP"],
  ["stop_sip", "Stop SIP"],
];

/** Rebalancing tips, for example from PowerUp Money. */
export function rebalanceBulk(): BulkConfig {
  return {
    title: "Bulk upload rebalancing tips",
    fileName: "kuberfloww-rebalance",
    columns: [
      { key: "date", label: "Tip date", type: "date", required: true, example: "13-12-2026" },
      { key: "action", label: "Action", type: "choice", choices: REBALANCE_ACTIONS.map(([, l]) => l), required: true, example: "Switch" },
      { key: "fund", label: "Fund", type: "text", required: true, example: "Parag Parikh Flexi Cap Fund Direct Growth" },
      { key: "to_fund", label: "Switch to fund", type: "text", example: "HDFC Index Fund Nifty 50 Plan Direct Growth" },
      { key: "amount", label: "Amount (₹)", type: "number", example: "10000" },
      { key: "units", label: "Units", type: "number", example: "" },
      { key: "source", label: "Source", type: "text", example: "PowerUp Money" },
      { key: "note", label: "Note", type: "text", example: "" },
    ],
    note: "Copy each tip from PowerUp Money into a row. KuberFloww does not place orders; you do each step in Groww and tick it off here.",
    keyOf: (r) => bulkKey(r.date, fromLabel(REBALANCE_ACTIONS, r.action), r.fund, r.to_fund, r.amount, r.units),
    existingKeys: async () =>
      (await all<{ plan_date: string; action: string; fund: string; to_fund: string | null; amount_paise: number | null; units: number | null }>(
        "rebalance_steps",
        "plan_date,action,fund,to_fund,amount_paise,units",
      )).map((x) => bulkKey(x.plan_date, x.action, x.fund, x.to_fund, x.amount_paise === null ? null : p(Number(x.amount_paise)), x.units === null ? null : Number(x.units))),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "rebalance_steps",
        rows.map((r) => ({
          user_id: uid,
          plan_date: r.date,
          action: fromLabel(REBALANCE_ACTIONS, r.action),
          fund: String(r.fund).trim(),
          to_fund: s(r.to_fund)?.trim() || null,
          amount_paise: r.amount === null ? null : toPaise(n(r.amount)),
          units: r.units === null ? null : n(r.units),
          source: s(r.source)?.trim() || null,
          note: s(r.note),
        })),
      );
    },
  };
}

export const POLICY_KINDS: [string, string][] = [
  ["term", "Term life"],
  ["health", "Health"],
  ["life", "Life / endowment / ULIP"],
  ["vehicle", "Vehicle"],
  ["home", "Home"],
  ["other", "Other"],
];
export const FREQUENCIES: [string, string][] = [
  ["monthly", "Monthly"],
  ["quarterly", "Quarterly"],
  ["half_yearly", "Half-yearly"],
  ["yearly", "Yearly"],
  ["single", "Single (one time)"],
];

export function assetsBulk(): BulkConfig {
  return {
    title: "Bulk upload FDs, PPF, gold, silver, property and other investments",
    fileName: "kuberfloww-investments",
    columns: [
      { key: "kind", label: "Type", type: "choice", choices: ASSET_KINDS.map(([, l]) => l), required: true, example: "Fixed deposit" },
      { key: "name", label: "Name", type: "text", required: true, example: "SBI FD 2026" },
      { key: "institution", label: "Bank or institution", type: "text", example: "SBI" },
      { key: "invested", label: "Amount invested (₹)", type: "number", required: true, example: "100000" },
      { key: "value", label: "Current value (₹)", type: "number", example: "" },
      { key: "units", label: "Quantity (grams or units)", type: "number", example: "" },
      { key: "price", label: "Price per gram or unit (₹)", type: "number", example: "" },
      { key: "symbol", label: "NSE symbol", type: "text", example: "" },
      { key: "rate", label: "Interest rate (%)", type: "number", example: "7.1" },
      { key: "start", label: "Start date", type: "date", example: "01-04-2026" },
      { key: "maturity", label: "Maturity date", type: "date", example: "01-04-2027" },
      { key: "note", label: "Note", type: "text", example: "" },
    ],
    note: "Leave Current value empty for an FD with a rate and start date; KuberFloww estimates the interest. For gold, silver, SGB and bonds fill Quantity and Price per gram or unit (and NSE symbol for SGB/bonds to get the price automatically).",
    keyOf: (r) => bulkKey(fromLabel(ASSET_KINDS, r.kind), r.name),
    existingKeys: async () => (await all<{ kind: string; name: string }>("assets", "kind,name")).map((a) => bulkKey(a.kind, a.name)),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "assets",
        rows.map((r) => ({
          user_id: uid,
          kind: fromLabel(ASSET_KINDS, r.kind),
          name: String(r.name).trim(),
          institution: s(r.institution)?.trim() || null,
          invested_paise: toPaise(n(r.invested)),
          current_value_paise: r.value === null ? null : toPaise(n(r.value)),
          units: r.units === null ? null : n(r.units),
          unit_price_paise: r.price === null ? null : toPaise(n(r.price)),
          symbol: s(r.symbol)?.trim().toUpperCase() || null,
          rate: r.rate === null ? null : n(r.rate),
          start_date: r.start,
          maturity_date: r.maturity,
          note: s(r.note),
        })),
      );
    },
  };
}

export function insuranceBulk(): BulkConfig {
  return {
    title: "Bulk upload insurance policies",
    fileName: "kuberfloww-insurance",
    columns: [
      { key: "kind", label: "Type", type: "choice", choices: POLICY_KINDS.map(([, l]) => l), required: true, example: "Health" },
      { key: "insurer", label: "Insurer", type: "text", required: true, example: "Star Health" },
      { key: "policy_no", label: "Policy number", type: "text", example: "" },
      { key: "cover", label: "Cover / sum assured (₹)", type: "number", example: "1000000" },
      { key: "premium", label: "Premium (₹)", type: "number", required: true, example: "18000" },
      { key: "frequency", label: "Pay every", type: "choice", choices: FREQUENCIES.map(([, l]) => l), required: true, example: "Yearly" },
      { key: "next_due", label: "Next due date", type: "date", example: "15-03-2027" },
      { key: "end", label: "Policy end date", type: "date", example: "" },
      { key: "note", label: "Note", type: "text", example: "" },
    ],
    keyOf: (r) => bulkKey(fromLabel(POLICY_KINDS, r.kind), r.insurer, r.policy_no, r.premium),
    existingKeys: async () =>
      (await all<{ kind: string; insurer: string; policy_no: string | null; premium_paise: number }>("insurance_policies", "kind,insurer,policy_no,premium_paise")).map((x) =>
        bulkKey(x.kind, x.insurer, x.policy_no, p(Number(x.premium_paise))),
      ),
    save: async (rows) => {
      const uid = await userId();
      await insertAll(
        "insurance_policies",
        rows.map((r) => ({
          user_id: uid,
          kind: fromLabel(POLICY_KINDS, r.kind),
          insurer: String(r.insurer).trim(),
          policy_no: s(r.policy_no)?.trim() || null,
          cover_paise: r.cover === null ? null : toPaise(n(r.cover)),
          premium_paise: toPaise(n(r.premium)),
          frequency: fromLabel(FREQUENCIES, r.frequency),
          next_due: r.next_due,
          end_date: r.end,
          note: s(r.note),
        })),
      );
    },
  };
}
