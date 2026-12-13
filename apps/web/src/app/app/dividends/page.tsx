"use client";

import { formatINR, toPaise } from "@kuberflow/core";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import BulkUpload from "@/components/bulk-upload";
import { dividendsBulk } from "@/lib/bulk";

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
  const gross = shown.reduce((n, d) => n + d.gross_paise, 0);
  const tds = shown.reduce((n, d) => n + d.tds_paise, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Dividend</h1>
        <select className={`${inputCls} w-32`} value={fy} onChange={(e) => setFy(e.target.value)}>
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
      <Card title="New dividend">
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
      </Card>
      <Card title={`FY ${fy} (${shown.length})`}>
        {shown.length === 0 ? (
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
      <BulkUpload {...dividendsBulk()} onDone={() => void load()} />
    </div>
  );
}
