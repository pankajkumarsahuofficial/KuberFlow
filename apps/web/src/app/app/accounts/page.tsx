"use client";

import { formatINR, toPaise } from "@kuberflow/core";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { ACCOUNT_LABEL, balances, db, listAccounts, listTxns, userId, type Account, type AccountKind } from "@/lib/db";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { accountsBulk } from "@/lib/bulk";

export default function AccountsPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [bal, setBal] = useState<Map<string, number>>(new Map());
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AccountKind>("bank");
  const [opening, setOpening] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, t] = await Promise.all([listAccounts(), listTxns()]);
      setAccounts(a);
      setBal(balances(a, t));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount / when inputs change
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { error } = await db()
      .from("accounts")
      .insert({ user_id: await userId(), name, kind, opening_balance_paise: toPaise(opening || 0) });
    if (error) return setError(error.message);
    setName("");
    setOpening("");
    void load();
  }

  async function archive(id: string) {
    await db().from("accounts").update({ archived: true }).eq("id", id);
    void load();
  }

  const total = accounts.filter((a) => a.kind !== "demat").reduce((s, a) => s + (bal.get(a.id) ?? 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Accounts</h1>
      <ErrorNote error={error} />
      <Card title="Balances" right={<span className="font-semibold tabular-nums">{formatINR(total)}</span>}>
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {accounts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span>
                {a.name} <span className="opacity-60">· {ACCOUNT_LABEL[a.kind]}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className={`tabular-nums ${(bal.get(a.id) ?? 0) < 0 ? "text-red-600" : ""}`}>
                  {formatINR(bal.get(a.id) ?? 0)}
                </span>
                <button className="text-xs underline opacity-60" onClick={() => archive(a.id)}>
                  Archive
                </button>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <AddCard title="New account">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <Field label="Name">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="HDFC savings" required />
          </Field>
          <Field label="Type">
            <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
              {Object.entries(ACCOUNT_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Current balance (₹)">
            <input className={inputCls} inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value.replace(/[^\d.-]/g, ""))} placeholder="0" />
          </Field>
          <button className={btnCls}>Add</button>
        </form>
        <p className="mt-2 text-xs opacity-60">Enter credit card or loan dues as a negative number, e.g. -25000.</p>
      </AddCard>
      <BulkUpload {...accountsBulk()} onDone={() => void load()} />
    </div>
  );
}
