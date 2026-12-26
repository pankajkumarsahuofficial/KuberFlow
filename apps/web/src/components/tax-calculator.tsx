"use client";

import { compareRegimes, TAX_YEAR, type TaxInput, type TaxResult } from "@kuberflow/core";
import { useMemo, useState } from "react";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

type Field = { key: string; label: string; hint?: string; allowNegative?: boolean };

const incomeFields: Field[] = [
  { key: "salary", label: "Gross salary (annual)" },
  { key: "otherIncome", label: "Interest, dividend, other income" },
  { key: "stcgEquity", label: "Shares/equity MF STCG", hint: "held 12 months or less", allowNegative: true },
  { key: "ltcgEquity", label: "Shares/equity MF LTCG", hint: "held over 12 months", allowNegative: true },
  { key: "fnoIncome", label: "F&O net profit/loss", allowNegative: true },
  { key: "intradayIncome", label: "Intraday net profit/loss", allowNegative: true },
];

const oldFields: Field[] = [
  { key: "sec80C", label: "80C (PF, ELSS, PPF, LIC)", hint: "max 1.5L" },
  { key: "sec80D", label: "80D health insurance" },
  { key: "sec80CCD1B", label: "80CCD(1B) NPS", hint: "max 50k" },
  { key: "hraExemption", label: "HRA exemption" },
  { key: "homeLoanInterest", label: "Home loan interest", hint: "max 2L" },
  { key: "professionalTax", label: "Professional tax" },
];

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-1 ${strong ? "font-semibold" : ""}`}>
      <span className="opacity-80">{label}</span>
      <span className="tabular-nums">{inr(value)}</span>
    </div>
  );
}

export function ResultCard({ title, r, best }: { title: string; r: TaxResult; best: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${best ? "border-emerald-600 bg-emerald-600/5" : "border-black/10 dark:border-white/15"}`}>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold">{title}</h3>
        {best && <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-xs text-white">Lower tax</span>}
      </div>
      <Row label="Slab income" value={r.slabIncome} />
      <Row label="Slab tax" value={r.slabTax} />
      {r.stcgTax > 0 && <Row label="STCG tax (20%)" value={r.stcgTax} />}
      {r.ltcgTax > 0 && <Row label="LTCG tax (12.5%)" value={r.ltcgTax} />}
      {r.ltcgOtherTax > 0 && <Row label="LTCG tax, other funds (12.5%)" value={r.ltcgOtherTax} />}
      {r.rebate > 0 && <Row label="87A rebate" value={-r.rebate} />}
      {r.surcharge > 0 && <Row label="Surcharge" value={r.surcharge} />}
      <Row label="Cess (4%)" value={r.cess} />
      <div className="mt-2 border-t border-black/10 pt-2 dark:border-white/15">
        <Row label="Total tax" value={r.totalTax} strong />
      </div>
    </div>
  );
}

export default function TaxCalculator() {
  const [values, setValues] = useState<Record<string, string>>({ salary: "1500000" });
  const num = (k: string) => Number(values[k] || 0);

  const result = useMemo(() => {
    const input: TaxInput = {
      salary: num("salary"),
      otherIncome: num("otherIncome"),
      stcgEquity: num("stcgEquity"),
      ltcgEquity: num("ltcgEquity"),
      fnoIncome: num("fnoIncome"),
      intradayIncome: num("intradayIncome"),
      deductions: Object.fromEntries(oldFields.map((f) => [f.key, num(f.key)])),
    };
    return compareRegimes(input);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values]);

  const field = (f: Field) => (
    <label key={f.key} className="flex flex-col gap-1 text-sm">
      <span>
        {f.label} {f.hint && <span className="opacity-60">({f.hint})</span>}
      </span>
      <input
        inputMode="numeric"
        className="rounded-lg border border-black/15 bg-transparent px-3 py-2 text-base tabular-nums md:text-sm dark:border-white/20"
        value={values[f.key] ?? ""}
        placeholder="0"
        onChange={(e) => {
          const re = f.allowNegative ? /[^\d-]/g : /\D/g;
          setValues((v) => ({ ...v, [f.key]: e.target.value.replace(re, "") }));
        }}
      />
    </label>
  );

  const cf = result[result.better].carryForward;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Tax calculator, Tax Year {TAX_YEAR}</h1>
        <p className="text-sm opacity-70">Old vs new regime with salary and trading income together. Enter losses as negative numbers.</p>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Income</h2>
          {incomeFields.map(field)}
          <h2 className="mt-2 font-semibold">Deductions (old regime only)</h2>
          {oldFields.map(field)}
        </section>
        <section className="flex flex-col gap-4">
          <ResultCard title="New regime" r={result.new} best={result.better === "new"} />
          <ResultCard title="Old regime" r={result.old} best={result.better === "old"} />
          <p className="text-sm">
            {result.better === "new" ? "New" : "Old"} regime saves you {inr(result.saving)}.
          </p>
          {(cf.intraday > 0 || cf.fno > 0 || cf.capital > 0) && (
            <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
              Loss to carry forward to future years: capital {inr(cf.capital)}, F&amp;O {inr(cf.fno)}, intraday{" "}
              {inr(cf.intraday)}. You must file your ITR by the due date to claim this.
            </p>
          )}
          <p className="text-xs opacity-60">
            An estimate, not tax advice. Assumes a resident individual below 60. Surcharge marginal relief and
            losses brought forward from earlier years are not included yet. Please confirm with a CA.
          </p>
        </section>
      </div>
    </div>
  );
}
