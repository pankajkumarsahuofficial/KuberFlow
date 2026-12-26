"use client";

import { emi, formatINR, fySplit, outstandingOn, prepaymentSaving, toPaise } from "@kuberflow/core";
import { useCallback, useEffect, useState } from "react";
import { Bar, Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import { LOAN_KINDS, loadLoans, type LoanKind, type LoanView } from "@/lib/loans";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { loansBulk } from "@/lib/bulk";

const rs = (n: number) => formatINR(toPaise(n));
const when = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

function LoanCard({ v, onChange, setError }: { v: LoanView; onChange: () => void; setError: (e: string) => void }) {
  const [amount, setAmount] = useState("");
  const t = today();
  const out = outstandingOn(v.rows, v.terms.principal, t);
  const paidEmis = v.rows.filter((r) => r.date <= t).length;
  const next = v.rows.find((r) => r.date > t);
  const fy = fyOf(t);
  const split = fySplit(v.rows, Number(fy.slice(0, 4)));
  const extra = Number(amount);
  const saving =
    extra > 0 && next
      ? prepaymentSaving({ principal: out, rate: v.terms.rate, months: v.rows.length - paidEmis, start: next.date }, extra, 1)
      : null;

  async function recordPrepayment() {
    if (!(extra > 0)) return;
    const { error } = await db()
      .from("loan_prepayments")
      .insert({ user_id: await userId(), loan_id: v.loan.id, paid_on: t, amount_paise: toPaise(extra) });
    if (error) return setError(error.message);
    setAmount("");
    onChange();
  }

  async function close() {
    const { error } = await db().from("loans").update({ closed: !v.loan.closed }).eq("id", v.loan.id);
    if (error) return setError(error.message);
    onChange();
  }

  return (
    <Card
      title={`${v.loan.name} · ${LOAN_KINDS.find(([k]) => k === v.loan.kind)?.[1]}`}
      right={
        <button className={ghostBtnCls} onClick={close}>
          {v.loan.closed ? "Reopen" : "Mark closed"}
        </button>
      }
    >
      <div className="grid gap-3 text-sm sm:grid-cols-4">
        <div>
          <p className="text-xs opacity-60">EMI</p>
          <p className="font-semibold tabular-nums">{rs(v.rows[0]?.emi ?? 0)}</p>
          <p className="text-xs opacity-60">{v.terms.rate}% a year</p>
        </div>
        <div>
          <p className="text-xs opacity-60">Outstanding today</p>
          <p className="font-semibold tabular-nums">{rs(out)}</p>
          <p className="text-xs opacity-60">of {rs(v.terms.principal)}</p>
        </div>
        <div>
          <p className="text-xs opacity-60">EMIs paid</p>
          <p className="font-semibold tabular-nums">
            {paidEmis} / {v.rows.length}
          </p>
          <p className="text-xs opacity-60">Ends {when(v.rows.at(-1)?.date ?? v.terms.start)}</p>
        </div>
        <div>
          <p className="text-xs opacity-60">This year (FY {fy})</p>
          <p className="tabular-nums">Interest {rs(split.interest)}</p>
          <p className="tabular-nums">Principal {rs(split.principal)}</p>
        </div>
      </div>
      <div className="mt-3">
        <Bar value={v.terms.principal - out} max={v.terms.principal} />
      </div>
      {v.loan.kind === "home" && (
        <p className="mt-2 text-xs opacity-70">
          Old regime: interest counts under sec 24(b) {v.loan.self_occupied ? "(up to ₹2 lakh for a self-occupied house)" : "(let-out house)"}, principal under 80C. Both
          are added to My tax automatically.
        </p>
      )}
      {v.loan.kind === "education" && <p className="mt-2 text-xs opacity-70">Old regime: interest is fully deductible under sec 80E. Added to My tax automatically.</p>}
      {!v.loan.closed && next && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Prepay an extra amount ₹">
            <input inputMode="decimal" className={`${inputCls} !w-40`} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          {saving && (
            <p className="pb-2 text-sm">
              Saves <b>{rs(saving.interestSaved)}</b> interest and <b>{saving.monthsSaved}</b> EMIs (ends {when(saving.newEnd)}).
            </p>
          )}
          <button className={ghostBtnCls} disabled={!(extra > 0)} onClick={recordPrepayment}>
            I paid this today
          </button>
        </div>
      )}
      {v.prepayments.length > 0 && (
        <p className="mt-2 text-xs opacity-60">
          Prepayments: {v.prepayments.map((p) => `${formatINR(Number(p.amount_paise))} on ${p.paid_on}`).join(", ")}
        </p>
      )}
    </Card>
  );
}

export default function LoansPage() {
  const [views, setViews] = useState<LoanView[] | null>(null);
  const [ready, setReady] = useState(true);
  const [form, setForm] = useState({ name: "", kind: "home" as LoanKind, amount: "", rate: "", years: "", start: today(), selfOccupied: true });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await loadLoans();
      setViews(r.views);
      setReady(r.ready);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  const months = Math.round(Number(form.years) * 12);
  const preview = Number(form.amount) > 0 && Number(form.rate) >= 0 && months > 0 ? emi(Number(form.amount), Number(form.rate), months) : 0;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim() || !(Number(form.amount) > 0) || !(months > 0) || form.rate === "") return setError("Please fill in name, amount, rate and tenure.");
    const { error } = await db().from("loans").insert({
      user_id: await userId(),
      name: form.name.trim(),
      kind: form.kind,
      principal_paise: toPaise(form.amount),
      rate: Number(form.rate),
      months,
      start_date: form.start,
      self_occupied: form.selfOccupied,
    });
    if (error) return setError(error.message);
    setForm({ ...form, name: "", amount: "", rate: "", years: "" });
    await load();
  }

  if (!views) return error ? <ErrorNote error={error} /> : <p className="text-sm opacity-60">Loading...</p>;
  const open = views.filter((v) => !v.loan.closed);
  const t = today();
  const totalOut = open.reduce((n, v) => n + outstandingOn(v.rows, v.terms.principal, t), 0);
  const totalEmi = open.reduce((n, v) => n + (v.rows.find((r) => r.date > t)?.emi ?? 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Loans and EMIs</h1>
      <ErrorNote error={error} />
      {!ready && <p className="rounded-lg bg-amber-100 p-2 text-sm text-amber-900">Loans are being set up. Please check back in a little while.</p>}
      {open.length > 0 && (
        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs opacity-60">Total outstanding</p>
              <p className="text-2xl font-semibold tabular-nums">{rs(totalOut)}</p>
            </div>
            <div>
              <p className="text-xs opacity-60">EMIs per month</p>
              <p className="text-2xl font-semibold tabular-nums">{rs(totalEmi)}</p>
            </div>
          </div>
        </Card>
      )}
      {views.map((v) => (
        <LoanCard key={v.loan.id} v={v} onChange={load} setError={setError} />
      ))}
      <AddCard title="Add a loan">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
          <Field label="Name">
            <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. SBI home loan" />
          </Field>
          <Field label="Type">
            <select className={inputCls} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as LoanKind })}>
              {LOAN_KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Loan amount ₹">
            <input inputMode="decimal" className={inputCls} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          </Field>
          <Field label="Interest rate % a year">
            <input inputMode="decimal" className={inputCls} value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} placeholder="8.5" />
          </Field>
          <Field label="Tenure (years)">
            <input inputMode="decimal" className={inputCls} value={form.years} onChange={(e) => setForm({ ...form, years: e.target.value })} placeholder="20" />
          </Field>
          <Field label="First EMI date">
            <input type="date" className={inputCls} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
          </Field>
          {form.kind === "home" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.selfOccupied} onChange={(e) => setForm({ ...form, selfOccupied: e.target.checked })} />I live in this house
            </label>
          )}
          <div className="flex items-end gap-3 sm:col-span-2">
            <button className={btnCls} disabled={!ready}>
              Add loan
            </button>
            {preview > 0 && <span className="pb-2 text-sm">EMI will be about {rs(preview)}</span>}
          </div>
        </form>
      </AddCard>
      <BulkUpload {...loansBulk()} onDone={() => void load()} />
    </div>
  );
}
