"use client";

import { formatINR, fromPaise, toPaise } from "@kuberflow/core";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { db, today, userId } from "@/lib/db";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import SalaryStatementImport from "@/components/salary-statement-import";
import { salaryBulk } from "@/lib/bulk";

const EARN = [
  ["basic_paise", "Basic"],
  ["hra_paise", "HRA"],
  ["special_allowance_paise", "Special allowance"],
  ["other_earnings_paise", "Other earnings / bonus"],
] as const;
const DED = [
  ["pf_employee_paise", "PF (employee)"],
  ["professional_tax_paise", "Professional tax"],
  ["tds_paise", "TDS (income tax)"],
] as const;
type Key = (typeof EARN)[number][0] | (typeof DED)[number][0];
type Payslip = { id: string; month: string; net_pay_paise: number } & Record<Key, number>;

const empty = Object.fromEntries([...EARN, ...DED].map(([k]) => [k, ""])) as Record<Key, string>;

export default function SalaryPage() {
  const [slips, setSlips] = useState<Payslip[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [form, setForm] = useState<Record<Key, string>>(empty);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db().from("payslips").select("*").order("month", { ascending: false });
    if (error) return setError(error.message);
    setSlips((data ?? []) as Payslip[]);
    setLoaded(true);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount / when inputs change
    void load();
  }, [load]);

  // Prefill from the latest payslip so a new month is one tap.
  useEffect(() => {
    const existing = slips.find((s) => s.month.startsWith(month)) ?? slips[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount / when inputs change
    if (existing) setForm(Object.fromEntries([...EARN, ...DED].map(([k]) => [k, String(fromPaise(existing[k] ?? 0))])) as Record<Key, string>);
  }, [month, slips]);

  const n = (k: Key) => toPaise(form[k] || 0);
  const gross = EARN.reduce((s, [k]) => s + n(k), 0);
  const deductions = DED.reduce((s, [k]) => s + n(k), 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const row = Object.fromEntries([...EARN, ...DED].map(([k]) => [k, n(k)]));
    const { error } = await db()
      .from("payslips")
      .upsert({ user_id: await userId(), month: `${month}-01`, ...row, net_pay_paise: gross - deductions }, { onConflict: "user_id,month" });
    if (error) return setError(error.message);
    void load();
  }

  const year = slips.slice(0, 12);
  const yGross = year.reduce((s, p) => s + EARN.reduce((x, [k]) => x + (p[k] ?? 0), 0), 0);
  const yNet = year.reduce((s, p) => s + p.net_pay_paise, 0);

  const field = ([k, label]: readonly [Key, string]) => (
    <Field key={k} label={`${label} (₹)`}>
      <input className={inputCls} inputMode="decimal" value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value.replace(/[^\d.]/g, "") }))} />
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Salary</h1>
      <ErrorNote error={error} />
      {year.length > 0 && (
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Card>
            <p className="opacity-70">Gross (last {year.length} months)</p>
            <p className="text-lg font-semibold tabular-nums">{formatINR(yGross)}</p>
          </Card>
          <Card>
            <p className="opacity-70">In-hand (last {year.length} months)</p>
            <p className="text-lg font-semibold tabular-nums">{formatINR(yNet)}</p>
          </Card>
        </div>
      )}
      {/* Only once the saved months are known, so a file never replaces them unasked. */}
      {loaded && <SalaryStatementImport existing={slips.map((s) => s.month)} onDone={() => void load()} />}
      <AddCard title="Payslip" right={<input type="month" aria-label="Month" className={`${inputCls} !w-auto`} value={month} onChange={(e) => setMonth(e.target.value)} />}>
        <form onSubmit={save} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">{EARN.map(field)}</div>
          <div className="grid gap-3 sm:grid-cols-3">{DED.map(field)}</div>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>
              Gross <b className="tabular-nums">{formatINR(gross)}</b> − Deductions <b className="tabular-nums">{formatINR(deductions)}</b> ={" "}
              In-hand <b className="tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(gross - deductions)}</b>
            </span>
            <button className={btnCls}>Save</button>
          </div>
        </form>
      </AddCard>
      {slips.length > 0 && (
        <Card title="Past payslips">
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {slips.map((s) => (
              <li key={s.id} className="flex justify-between py-2">
                <span>{s.month.slice(0, 7)}</span>
                <span className="tabular-nums">In-hand {formatINR(s.net_pay_paise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <BulkUpload {...salaryBulk()} onDone={() => void load()} />
    </div>
  );
}
