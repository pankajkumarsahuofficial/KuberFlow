"use client";

import { formatINR, toPaise, type Frequency } from "@kuberflow/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { db, listAccounts, listCategories, today, userId, type Account, type Category, type RecurringRule } from "@/lib/db";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { recurringBulk } from "@/lib/bulk";

const FREQ: Record<Frequency, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" };

export default function RecurringPage() {
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    kind: "expense" as "income" | "expense",
    amount: "",
    account_id: "",
    category_id: "",
    frequency: "monthly" as Frequency,
    next_date: today(),
    note: "",
  });

  const load = useCallback(async () => {
    try {
      const [r, a, c] = await Promise.all([
        db().from("recurring_rules").select("*").order("next_date"),
        listAccounts(),
        listCategories(),
      ]);
      setRules((r.data ?? []) as RecurringRule[]);
      setAccounts(a);
      setCats(c);
      setForm((f) => ({ ...f, account_id: f.account_id || a[0]?.id || "" }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount / when inputs change
    void load();
  }, [load]);

  const catName = useMemo(() => new Map(cats.map((c) => [c.id, c.name])), [cats]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { error } = await db()
      .from("recurring_rules")
      .insert({
        user_id: await userId(),
        kind: form.kind,
        amount_paise: toPaise(form.amount),
        account_id: form.account_id,
        category_id: form.category_id || null,
        frequency: form.frequency,
        next_date: form.next_date,
        note: form.note || null,
      });
    if (error) return setError(error.message);
    setForm((f) => ({ ...f, amount: "", note: "" }));
    void load();
  }

  async function toggle(r: RecurringRule) {
    await db().from("recurring_rules").update({ active: !r.active }).eq("id", r.id);
    void load();
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Recurring entries</h1>
      <p className="text-sm opacity-70">Entries like salary, rent, EMI or SIP. The app adds them automatically on the due date.</p>
      <ErrorNote error={error} />
      <Card title="Active rules">
        {rules.length === 0 ? (
          <p className="text-sm opacity-60">No rules yet.</p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {rules.map((r) => (
              <li key={r.id} className={`flex items-center justify-between gap-3 py-2 ${r.active ? "" : "opacity-50"}`}>
                <div>
                  <p>
                    {r.note || catName.get(r.category_id ?? "") || (r.kind === "income" ? "Income" : "Expense")} ·{" "}
                    {FREQ[r.frequency]}
                  </p>
                  <p className="text-xs opacity-60">Agli date: {r.next_date}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`tabular-nums ${r.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>
                    {formatINR(r.amount_paise)}
                  </span>
                  <button className="text-xs underline opacity-70" onClick={() => toggle(r)}>
                    {r.active ? "Pause" : "Resume"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <AddCard title="New rule">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
          <Field label="Type">
            <select className={inputCls} value={form.kind} onChange={set("kind")}>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </Field>
          <Field label="Amount (₹)">
            <input className={inputCls} inputMode="decimal" required value={form.amount} onChange={set("amount")} />
          </Field>
          <Field label="How often">
            <select className={inputCls} value={form.frequency} onChange={set("frequency")}>
              {Object.entries(FREQ).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Account">
            <select className={inputCls} value={form.account_id} onChange={set("account_id")} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <select className={inputCls} value={form.category_id} onChange={set("category_id")}>
              <option value="">Uncategorised</option>
              {cats.filter((c) => c.kind === form.kind).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="First date">
            <input type="date" className={inputCls} value={form.next_date} onChange={set("next_date")} required />
          </Field>
          <Field label="Name / note">
            <input className={inputCls} value={form.note} onChange={set("note")} placeholder="e.g. House rent" />
          </Field>
          <div className="flex items-end sm:col-span-2">
            <button className={btnCls}>Create rule</button>
          </div>
        </form>
      </AddCard>
      <BulkUpload {...recurringBulk(accounts)} onDone={() => void load()} />
    </div>
  );
}
