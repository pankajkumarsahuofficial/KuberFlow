"use client";

import { formatINR, readableNarration, toPaise } from "@kuberflow/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { transactionsBulk } from "@/lib/bulk";
import {
  db,
  listAccounts,
  listCategories,
  listTxns,
  today,
  userId,
  type Account,
  type Category,
  type Txn,
  type TxnKind,
} from "@/lib/db";

const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

export default function MoneyPage() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [kind, setKind] = useState<TxnKind>("expense");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    try {
      const [a, c, t] = await Promise.all([listAccounts(), listCategories(), listTxns(`${month}-01`, monthEnd(month))]);
      setAccounts(a);
      setCats(c);
      setTxns(t);
      setAccountId((cur) => cur || a[0]?.id || "");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [month]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount / when inputs change
    void load();
  }, [load]);

  const catName = useMemo(() => new Map(cats.map((c) => [c.id, c.name])), [cats]);
  const accName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const income = txns.filter((t) => t.kind === "income").reduce((s, t) => s + t.amount_paise, 0);
  const expense = txns.filter((t) => t.kind === "expense").reduce((s, t) => s + t.amount_paise, 0);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (kind === "transfer" && (!toAccountId || toAccountId === accountId))
      return setError("Choose a different account for the transfer");
    const { error } = await db()
      .from("transactions")
      .insert({
        user_id: await userId(),
        account_id: accountId,
        kind,
        amount_paise: toPaise(amount),
        txn_date: date,
        note: note || null,
        category_id: kind === "transfer" ? null : categoryId || null,
        transfer_account_id: kind === "transfer" ? toAccountId : null,
      });
    if (error) return setError(error.message);
    setAmount("");
    setNote("");
    if (date.slice(0, 7) !== month) setMonth(date.slice(0, 7));
    else void load();
  }

  async function remove(id: string) {
    await db().from("transactions").delete().eq("id", id);
    void load();
  }

  const kindCats = cats.filter((c) => c.kind === kind);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Expenses and income</h1>
        <input type="month" aria-label="Month" className={`${inputCls} !w-auto`} value={month} onChange={(e) => setMonth(e.target.value)} />
      </div>
      <ErrorNote error={error} />
      <div className="grid grid-cols-3 gap-3 text-sm">
        <Card>
          <p className="opacity-70">Income</p>
          <p className="text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(income)}</p>
        </Card>
        <Card>
          <p className="opacity-70">Expenses</p>
          <p className="text-lg font-semibold tabular-nums text-red-600">{formatINR(expense)}</p>
        </Card>
        <Card>
          <p className="opacity-70">Savings</p>
          <p className="text-lg font-semibold tabular-nums">{formatINR(income - expense)}</p>
        </Card>
      </div>

      <AddCard title="New entry">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
          <div className="flex gap-2 sm:col-span-3">
            {(["expense", "income", "transfer"] as const).map((k) => (
              <button
                type="button"
                key={k}
                onClick={() => {
                  setKind(k);
                  setCategoryId("");
                }}
                className={`rounded-full px-3 py-1 text-sm ${kind === k ? "bg-emerald-700 text-white" : "border border-black/15 dark:border-white/20"}`}
              >
                {k === "expense" ? "Expense" : k === "income" ? "Income" : "Transfer"}
              </button>
            ))}
          </div>
          <Field label="Amount (₹)">
            <input className={inputCls} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field label={kind === "transfer" ? "From account" : "Account"}>
            <select className={inputCls} value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          {kind === "transfer" ? (
            <Field label="To account">
              <select className={inputCls} value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                <option value="">Select</option>
                {accounts.filter((a) => a.id !== accountId).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Category">
              <select className={inputCls} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Uncategorised</option>
                {kindCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Date">
            <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Note">
            <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </Field>
          <div className="flex items-end">
            <button className={`${btnCls} w-full`} disabled={!accounts.length}>
              Save
            </button>
          </div>
        </form>
      </AddCard>

      <Card title={`Entries (${txns.length})`}>
        {txns.length === 0 ? (
          <p className="text-sm opacity-60">No entries this month.</p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {txns.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate">
                    {t.kind === "transfer"
                      ? `${accName.get(t.account_id)} → ${accName.get(t.transfer_account_id ?? "")}`
                      : (catName.get(t.category_id ?? "") ?? "Uncategorised")}
                    {t.note && <span className="opacity-60"> · {readableNarration(t.note)}</span>}
                  </p>
                  <p className="text-xs opacity-60">
                    {t.txn_date} · {accName.get(t.account_id)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span
                    className={`tabular-nums ${t.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : t.kind === "expense" ? "text-red-600" : ""}`}
                  >
                    {t.kind === "expense" ? "-" : t.kind === "income" ? "+" : ""}
                    {formatINR(t.amount_paise, { decimals: true })}
                  </span>
                  <button className="text-xs underline opacity-60" onClick={() => remove(t.id)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <BulkUpload {...transactionsBulk(accounts)} onDone={() => void load()} />
    </div>
  );
}
