"use client";

import { ADVANCE_THRESHOLD, advanceTax, compareRegimes, fromPaise, toPaise } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import { loadTaxData, type TaxData } from "@/lib/tax-data";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { taxPaymentsBulk } from "@/lib/bulk";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const nice = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

interface Payment {
  id: string;
  paid_on: string;
  amount_paise: number;
  kind: string;
  challan: string | null;
}

export default function AdvanceTaxPage() {
  const fy = fyOf(today());
  const fyStart = Number(fy.slice(0, 4));
  const [data, setData] = useState<TaxData | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [form, setForm] = useState({ date: today(), amount: "", challan: "" });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [d, p] = await Promise.all([loadTaxData(fy, true), db().from("tax_payments").select("*").eq("fy", fy).order("paid_on")]);
    setData(d);
    if (p.error) {
      setError(/does not exist|schema cache/i.test(p.error.message) ? "Payment tracking is being set up. Please try again in a few minutes." : p.error.message);
      return;
    }
    setPayments((p.data ?? []) as Payment[]);
  }, [fy]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    load().catch((e) => setError((e as Error).message));
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = toPaise(form.amount || 0);
    if (amount <= 0) return setError("Enter the amount paid.");
    const { error } = await db()
      .from("tax_payments")
      .insert({ user_id: await userId(), fy, paid_on: form.date, amount_paise: amount, kind: "advance", challan: form.challan || null });
    if (error) return setError(error.message);
    setForm({ ...form, amount: "", challan: "" });
    await load();
  }

  async function remove(id: string) {
    const { error } = await db().from("tax_payments").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  if (!data) return error ? <ErrorNote error={error} /> : <p className="text-sm opacity-60">Loading...</p>;

  const result = compareRegimes(data.input);
  const best = result[result.better];
  const tds = data.tdsPaid + data.otherTds;
  const adv = advanceTax(
    fyStart,
    best.totalTax - tds,
    payments.map((p) => ({ date: p.paid_on, amount: fromPaise(Number(p.amount_paise)) })),
    today(),
  );
  const nextLeft = adv.next ? Math.max(0, adv.next.dueAmount - adv.totalPaid) : 0;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Advance tax (FY {fy})</h1>
      <p className="text-sm opacity-70">
        If your tax for the year, after TDS, is {inr(ADVANCE_THRESHOLD)} or more, you must pay it in four parts during the year. This usually
        applies when you have trading profit, capital gains, dividends or interest on top of salary. Estimate based on{" "}
        <Link href="/app/tax" className="underline">My tax</Link>, with salary projected for the full year.
      </p>
      <ErrorNote error={error} />

      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="text-xs opacity-60">Estimated tax for the year</p>
            <p className="text-xl font-semibold tabular-nums">{inr(best.totalTax)}</p>
            <p className="text-xs opacity-60">{result.better === "new" ? "New" : "Old"} regime, minus TDS {inr(tds)}</p>
          </div>
          <div>
            <p className="text-xs opacity-60">To cover by advance tax</p>
            <p className="text-xl font-semibold tabular-nums">{inr(adv.net)}</p>
            <p className="text-xs opacity-60">Paid so far {inr(adv.totalPaid)}</p>
          </div>
          <div>
            <p className="text-xs opacity-60">{adv.needed ? (adv.next ? `Pay by ${nice(adv.next.due)}` : "Year's instalments are over") : "Advance tax"}</p>
            <p className={`text-xl font-semibold tabular-nums ${adv.needed && nextLeft > 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}`}>
              {adv.needed ? (adv.next ? inr(nextLeft) : inr(Math.max(0, adv.net - adv.totalPaid))) : "Not needed"}
            </p>
            {adv.needed && adv.interestEstimate > 0 && <p className="text-xs text-red-600">Interest so far for late payment: about {inr(adv.interestEstimate)}</p>}
          </div>
        </div>
      </Card>

      {adv.needed && (
        <Card title="Instalments">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs opacity-60">
                <th className="py-1">Due date</th>
                <th className="text-right">Total due by then</th>
                <th className="text-right">Paid by then</th>
                <th className="text-right">Short</th>
                <th className="text-right">Interest</th>
              </tr>
            </thead>
            <tbody>
              {adv.instalments.map((i) => (
                <tr key={i.due} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1.5">
                    {nice(i.due)} <span className="text-xs opacity-60">({i.cumulativePct}%)</span>
                  </td>
                  <td className="text-right tabular-nums">{inr(i.dueAmount)}</td>
                  <td className="text-right tabular-nums">{inr(i.paid)}</td>
                  <td className={`text-right tabular-nums ${i.shortfall > 0 ? "text-red-600" : ""}`}>{inr(i.shortfall)}</td>
                  <td className="text-right tabular-nums">{i.due < today() ? inr(i.interest) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs opacity-60">
            Pay on the income tax portal: e-Pay Tax &gt; New payment &gt; Income Tax &gt; Advance Tax. Gains made late in the year (for
            example a big sale in January) only need to be covered from the next instalment, so interest may be lower than shown.
          </p>
        </Card>
      )}

      <AddCard title="Payments made">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-4">
          <Field label="Date paid">
            <input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Field label="Amount (₹)">
            <input className={inputCls} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          </Field>
          <Field label="Challan / CIN (optional)">
            <input className={inputCls} value={form.challan} onChange={(e) => setForm({ ...form, challan: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <button className={btnCls}>Add payment</button>
          </div>
        </form>
        {payments.length > 0 && (
          <table className="mt-3 w-full text-sm">
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1.5">{nice(p.paid_on)}</td>
                  <td className="text-xs opacity-70">{p.challan}</td>
                  <td className="text-right tabular-nums">{inr(fromPaise(Number(p.amount_paise)))}</td>
                  <td className="text-right">
                    <button className={ghostBtnCls} onClick={() => remove(p.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </AddCard>
      <p className="text-xs opacity-60">An estimate, not tax advice. Interest is shown in simple form; the final figure comes when you file your ITR.</p>
      <BulkUpload {...taxPaymentsBulk()} onDone={() => void load()} />
    </div>
  );
}
