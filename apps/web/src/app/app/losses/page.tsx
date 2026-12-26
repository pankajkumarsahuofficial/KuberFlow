"use client";

import { LOSS_KINDS, broughtForwardFor, fromPaise, lastUseFy, toPaise, type LossKind } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { lossesBulk } from "@/lib/bulk";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const label = (k: LossKind) => LOSS_KINDS.find(([x]) => x === k)![1];

interface Loss {
  id: string;
  fy: string;
  kind: LossKind;
  amount_paise: number;
  note: string | null;
}

export default function LossesPage() {
  const thisFy = fyOf(today());
  const start = Number(thisFy.slice(0, 4));
  // Losses can be from up to 8 years back.
  const years = Array.from({ length: 8 }, (_, i) => `${start - 1 - i}-${String((start - i) % 100).padStart(2, "0")}`);

  const [rows, setRows] = useState<Loss[]>([]);
  const [form, setForm] = useState({ fy: years[0]!, kind: "stcl" as LossKind, amount: "", note: "" });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db().from("past_losses").select("*").order("fy");
    if (error) {
      setError(/does not exist|schema cache/i.test(error.message) ? "This feature is being set up. Please try again in a few minutes." : error.message);
      return;
    }
    setRows((data ?? []) as Loss[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = toPaise(form.amount || 0);
    if (amount <= 0) return setError("Enter the loss as a positive amount.");
    const { error } = await db()
      .from("past_losses")
      .insert({ user_id: await userId(), fy: form.fy, kind: form.kind, amount_paise: amount, note: form.note || null });
    if (error) return setError(error.message);
    setForm({ ...form, amount: "", note: "" });
    await load();
  }

  async function remove(id: string) {
    const { error } = await db().from("past_losses").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  const bf = broughtForwardFor(
    rows.map((r) => ({ fy: r.fy, kind: r.kind, amount: fromPaise(Number(r.amount_paise)) })),
    thisFy,
  );

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Past losses (carry forward)</h1>
      <p className="text-sm opacity-70">
        Enter losses from earlier years that you reported in your ITR (Schedule CFL of that year&apos;s return). KuberFloww sets them off against
        this year&apos;s gains in <Link href="/app/tax" className="underline">My tax</Link> and the{" "}
        <Link href="/app/itr" className="underline">ITR</Link> page. Enter only what is still left after earlier years&apos; set-off.
      </p>
      <ErrorNote error={error} />

      <Card title={`Usable in FY ${thisFy}`}>
        <div className="grid gap-2 sm:grid-cols-4">
          {LOSS_KINDS.map(([k, name]) => (
            <div key={k}>
              <p className="text-xs opacity-60">{name}</p>
              <p className="text-lg font-semibold tabular-nums">{inr(bf.total[k])}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs opacity-60">
          Rules: short-term capital loss can reduce short-term or long-term gains; long-term capital loss only long-term gains. F&amp;O loss can
          reduce any business income (F&amp;O or intraday), intraday loss only intraday profit. None of these can reduce salary. Capital and F&amp;O
          losses last 8 years, intraday losses 4 years, and only if that year&apos;s ITR was filed on time.
        </p>
      </Card>

      <AddCard title="Add a loss">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-4">
          <Field label="Year of the loss">
            <select className={inputCls} value={form.fy} onChange={(e) => setForm({ ...form, fy: e.target.value })}>
              {years.map((y) => (
                <option key={y} value={y}>
                  FY {y}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select className={inputCls} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as LossKind })}>
              {LOSS_KINDS.map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Amount still to carry (₹)">
            <input className={inputCls} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          </Field>
          <Field label="Note (optional)">
            <input className={inputCls} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          <div className="sm:col-span-4">
            <button className={btnCls}>Add loss</button>
          </div>
        </form>
      </AddCard>

      <Card title="Your losses">
        {rows.length === 0 ? (
          <p className="text-sm opacity-60">No past losses added.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs opacity-60">
                <th className="py-1">Year</th>
                <th>Type</th>
                <th className="text-right">Amount</th>
                <th>Usable till</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const till = lastUseFy(r.fy, r.kind);
                const expired = till < thisFy;
                return (
                  <tr key={r.id} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1.5">FY {r.fy}</td>
                    <td>
                      {label(r.kind)}
                      {r.note && <span className="block text-xs opacity-60">{r.note}</span>}
                    </td>
                    <td className="text-right tabular-nums">{inr(fromPaise(Number(r.amount_paise)))}</td>
                    <td className={expired ? "text-red-600" : ""}>{expired ? `Expired (FY ${till})` : `FY ${till}`}</td>
                    <td className="text-right">
                      <button className={ghostBtnCls} onClick={() => remove(r.id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
      <BulkUpload {...lossesBulk()} onDone={() => void load()} />
    </div>
  );
}
