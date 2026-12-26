"use client";

import { formatINR, toPaise } from "@kuberflow/core";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { dividendsBulk } from "@/lib/bulk";
import { loadTaxData, type TaxData } from "@/lib/tax-data";
import Link from "next/link";

interface Dividend {
  id: string;
  symbol: string;
  pay_date: string;
  gross_paise: number;
  tds_paise: number;
}

export default function DividendsPage() {
  const [list, setList] = useState<Dividend[]>([]);
  const [fy, setFy] = useState(fyOf(today()));
  const [form, setForm] = useState({ symbol: "", date: today(), gross: "", tds: "" });
  /** What My tax counts for the year: this list, bank entries and the AIS, each payout once. */
  const [counted, setCounted] = useState<TaxData["dividendIncome"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db().from("dividends").select("id,symbol,pay_date,gross_paise,tds_paise").order("pay_date", { ascending: false });
    if (error) throw new Error(error.message);
    setList(data as Dividend[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch((e) => setError((e as Error).message));
  }, [load]);

  useEffect(() => {
    let live = true;
    loadTaxData(fy, false)
      .then((d) => live && setCounted(d.dividendIncome))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [fy, list]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const gross = toPaise(form.gross);
      if (!form.symbol.trim() || !(gross > 0)) throw new Error("Please enter the share name and amount.");
      const { error } = await db()
        .from("dividends")
        .insert({ user_id: await userId(), symbol: form.symbol.trim().toUpperCase(), pay_date: form.date, gross_paise: gross, tds_paise: toPaise(form.tds || 0) });
      if (error) throw new Error(error.message);
      setForm({ symbol: "", date: form.date, gross: "", tds: "" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const { error } = await db().from("dividends").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  const years = [...new Set(list.map((d) => fyOf(d.pay_date)).concat(fyOf(today())))].sort().reverse();
  const shown = list.filter((d) => fyOf(d.pay_date) === fy);
  const gross = toPaise(counted?.total ?? 0);
  const tds = toPaise(counted?.tds ?? 0);
  const others = counted?.rows.filter((r) => r.from !== "page") ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Dividend</h1>
        <select aria-label="Financial year" className={`${inputCls} !w-36`} value={fy} onChange={(e) => setFy(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              FY {y}
            </option>
          ))}
        </select>
      </div>
      <ErrorNote error={error} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs opacity-60">Total dividend</p>
          <p className="text-xl font-semibold tabular-nums">{formatINR(gross)}</p>
        </Card>
        <Card>
          <p className="text-xs opacity-60">TDS deducted</p>
          <p className="text-xl font-semibold tabular-nums">{formatINR(tds)}</p>
        </Card>
        <Card>
          <p className="text-xs opacity-60">Received in bank</p>
          <p className="text-xl font-semibold tabular-nums">{formatINR(gross - tds)}</p>
        </Card>
      </div>
      <p className="text-xs opacity-60">
        Dividend is taxed at your slab rate along with salary. A company deducts 10% TDS once it pays you over ₹10,000 in a year,
        and this shows in Form 26AS / AIS.
      </p>
      <AddCard title="New dividend">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-5">
          <Field label="Share">
            <input className={inputCls} value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value })} placeholder="ITC" />
          </Field>
          <Field label="Date">
            <input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Field label="Gross amount ₹">
            <input inputMode="decimal" className={inputCls} value={form.gross} onChange={(e) => setForm({ ...form, gross: e.target.value })} />
          </Field>
          <Field label="TDS ₹">
            <input inputMode="decimal" className={inputCls} value={form.tds} onChange={(e) => setForm({ ...form, tds: e.target.value })} placeholder="0" />
          </Field>
          <div className="flex items-end">
            <button className={`${btnCls} w-full`} disabled={busy}>
              Add
            </button>
          </div>
        </form>
      </AddCard>
      <Card title={`FY ${fy} (${shown.length})`}>
        {shown.length === 0 && others.length > 0 ? null : shown.length === 0 ? (
          <p className="text-sm opacity-60">No dividends this year.</p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {shown.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                <span className="w-24 text-xs tabular-nums opacity-70">{d.pay_date}</span>
                <span className="flex-1">{d.symbol}</span>
                <span className="tabular-nums">
                  {formatINR(d.gross_paise, { decimals: true })}
                  {d.tds_paise > 0 && <span className="text-xs opacity-60"> (TDS {formatINR(d.tds_paise)})</span>}
                </span>
                <button className={ghostBtnCls} onClick={() => remove(d.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {counted && (others.length > 0 || counted.repeats.length > 0) && (
        <Card title="From bank statements and the AIS">
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {others.map((d, i) => (
              <li key={i} className="flex items-center justify-between gap-2 py-2">
                <span className="w-24 shrink-0 text-xs tabular-nums opacity-70">{d.from === "ais" ? "AIS" : d.pay_date}</span>
                <span className="min-w-0 flex-1 break-words">{d.symbol}</span>
                <span className="text-right tabular-nums">
                  {formatINR(toPaise(d.gross), { decimals: true })}
                  {d.tds > 0 && <span className="text-xs opacity-60"> (TDS {formatINR(toPaise(d.tds))})</span>}
                </span>
              </li>
            ))}
            {counted.repeats.map((r, i) => (
              <li key={`r${i}`} className="flex items-center justify-between gap-2 py-2 opacity-60">
                <span className="w-24 shrink-0 text-xs tabular-nums">{r.date}</span>
                <span className="min-w-0 flex-1 break-words">
                  {r.note} <span className="block text-xs">Not counted again: same as {r.same} in the list above</span>
                </span>
                <span className="tabular-nums line-through">{formatINR(toPaise(r.amount), { decimals: true })}</span>
              </li>
            ))}
          </ul>
          {counted.unsure >= 1 && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
              {formatINR(toPaise(counted.unsure))} in the AIS could not be matched by name with your entries, so it was taken as the same money. If it is a separate dividend, add it above
              with the company&apos;s name.
            </p>
          )}
          <p className="mt-2 text-xs opacity-60">
            Bank entries are the ones in the Dividend category in{" "}
            <Link href="/app/money" className="underline">
              Money
            </Link>
            . An AIS line shows only what is not in your entries yet.
          </p>
        </Card>
      )}
      <BulkUpload {...dividendsBulk()} onDone={() => void load()} />
    </div>
  );
}
