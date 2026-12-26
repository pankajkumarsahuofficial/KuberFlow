"use client";

import { compareRegimes, employerNpsSaving, formatINR, RULES, splitGain, toPaise, type ExtraKind, type NextYear as Next, type PlanFigures, type PlanKey, type TaxInput } from "@kuberflow/core";
import { useMemo, useState } from "react";
import { Bar, Card, Field, inputCls } from "@/components/ui";
import { Figure } from "@/components/plan-figure";

const inr = (n: number) => formatINR(toPaise(Math.round(n)));
const LIMIT = RULES.new.rebateIncomeLimit;
const endYear = (fy: string) => Number(fy.slice(0, 4)) + 1;
export const nextFy = (fy: string) => `${endYear(fy)}-${String(endYear(fy) + 1).slice(2)}`;

const KINDS: [ExtraKind, string][] = [
  ["ltcgEquity", "Gain on shares or equity funds held over 1 year"],
  ["stcgEquity", "Gain on shares or equity funds held up to 1 year"],
  ["ltcgOther", "Long-term gain on gold, overseas funds or bonds"],
  ["stcgOther", "Short-term gain on gold, overseas funds or bonds"],
  ["otherIncome", "Interest, bonus or other income"],
];

/** Tax on a planned sale or extra income: all this year, all next year, or split. Nothing is saved. */
export function WhatIf({ input, next, fy }: { input: TaxInput; next: TaxInput; fy: string }) {
  const [kind, setKind] = useState<ExtraKind>("ltcgEquity");
  const [text, setText] = useState("");
  const amount = Number(text);
  const plan = useMemo(() => (amount > 0 ? splitGain(input, next, kind, amount) : null), [input, next, kind, amount]);
  const y = endYear(fy);
  const both = plan && plan.now > 0 && plan.later > 0 && plan.tax < Math.min(plan.allNow, plan.allNext);
  return (
    <Card title="What if I sell or earn more?">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kind">
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as ExtraKind)}>
            {KINDS.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Extra gain or income (₹)">
          <input inputMode="numeric" className={inputCls} placeholder="e.g. 100000" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 10))} />
        </Field>
      </div>
      {plan && (
        <div className="mt-3 text-sm">
          <table className="w-full">
            <tbody>
              {(
                [
                  [`All by 31 March ${y}`, plan.allNow],
                  [`All from 1 April ${y}`, plan.allNext],
                  ...(both ? [[`${inr(plan.now)} by 31 March, ${inr(plan.later)} after`, plan.tax]] : []),
                ] as [string, number][]
              ).map(([label, tax]) => (
                <tr key={label} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1.5 pr-2">{label}</td>
                  <td className={`text-right whitespace-nowrap tabular-nums ${tax === plan.tax ? "font-semibold text-emerald-700 dark:text-emerald-400" : ""}`}>{inr(tax)} extra tax</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs opacity-70">
            Counts the ₹12 lakh limit of both years. You can choose the year for a sale; interest and salary are taxed in the year they fall in. Prices can move while you wait.
          </p>
        </div>
      )}
    </Card>
  );
}

export function NextYear({ input, plan, next, fy, onSave }: { input: TaxInput; plan: PlanFigures; next: Next; fy: string; onSave: (key: PlanKey, v: number | null) => Promise<void> }) {
  const income = compareRegimes(next.input).new.rebateIncome;
  const room = LIMIT - income;
  const bf = next.input.broughtForward ?? {};
  const losses = (bf.stcl ?? 0) + (bf.ltcl ?? 0) + (bf.speculative ?? 0) + (bf.nonSpeculative ?? 0);
  const arrears = plan.nextArrears ?? 0;
  return (
    <Card title={`Next year (FY ${nextFy(fy)})`}>
      <p className="mb-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
        Worked out with this year&apos;s tax rates. The Budget, usually on 1 February, can change them for FY {nextFy(fy)}.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Figure label="Gross salary (₹)" auto={next.autoSalary} typed={plan.nextSalary} onSave={(v) => onSave("nextSalary", v)} hint="This year's salary plus 5% for increment and DA." />
        <Figure label="Interest, dividend and other income (₹)" auto={input.otherIncome ?? 0} typed={plan.nextOtherIncome} onSave={(v) => onSave("nextOtherIncome", v)} hint="Same as this year." />
        <Figure
          label="Salary arrears you expect (₹)"
          auto={0}
          typed={plan.nextArrears}
          onSave={(v) => onSave("nextArrears", v)}
          hint="For example after the 8th Pay Commission. Leave 0 until an amount is known."
        />
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs opacity-70">Estimated tax, before any gains</p>
          <p className="text-2xl font-semibold tabular-nums">{inr(next.tax)}</p>
          <p className="text-xs opacity-70">{next.better === "new" ? "New" : "Old"} regime</p>
        </div>
        <div className="flex flex-col justify-end gap-1">
          <Bar value={income} max={LIMIT} />
          <p className="text-xs opacity-80">
            Income {inr(income)} of the ₹12 lakh limit.{" "}
            {room >= 0 ? <>{inr(room)} is left for gains and extra income.</> : <>Over by {inr(-room)}, so slab tax applies.</>}
          </p>
        </div>
      </div>
      {arrears > 0 && (
        <p className="mt-3 text-sm">
          {next.arrearsTax > 0 ? `The arrears add ${inr(next.arrearsTax)} of tax.` : "The arrears bring no extra tax."}{" "}
          {next.arrearsRelief > 0 && (
            <>
              Relief for arrears of earlier years (section 157) may take back about {inr(next.arrearsRelief)}. File Form 39 before your ITR to get it. This is a rough figure, as if all of it belonged to FY {fy}.
            </>
          )}
        </p>
      )}
      {losses > 0 && <p className="mt-3 text-sm">Unused losses of {inr(losses)} come along to next year if this year&apos;s ITR is filed on time.</p>}
    </Card>
  );
}

export function LegalWays({ input, next, fy }: { input: TaxInput; next: Next; fy: string }) {
  const y = endYear(fy);
  const c = compareRegimes(input);
  const nps = [employerNpsSaving(input, 10_000), employerNpsSaving(next.input, 10_000)] as const;
  const ways: [string, React.ReactNode][] = [
    [
      "Pick the cheaper regime every year",
      <>
        {c.better === "new" ? "The new" : "The old"} regime is cheaper this year{c.saving > 0 ? ` by ${inr(c.saving)}` : ""}. With only salary, interest and gains you choose it in the ITR itself, filed by the due date. With
        business or F&amp;O income, switching has its own form and limits.
      </>,
    ],
    [
      "Use the tax-free ₹1.25 lakh in both years",
      <>
        Long-term gain on shares and equity funds up to ₹1.25 lakh a year has no tax of its own. A sale by 31 March {y} uses this year&apos;s limit, a sale from 1 April {y} the next one. Try amounts under
        &quot;What if&quot; above.
      </>,
    ],
    ["Hold for the long term", <>Shares and equity funds held over 12 months are taxed at 12.5% instead of 20%. See &quot;Wait before selling&quot; in the harvesting section.</>],
    [
      "Employer's NPS contribution",
      <>
        If your employer pays into NPS, up to 14% of basic + DA is left out of income in the new regime too.{" "}
        {nps[0] > 0 || nps[1] > 0
          ? `Every ₹10,000 saves about ${inr(nps[0])} this year and ${inr(nps[1])} next year.`
          : "It would save nothing for you now, because your salary is already free of tax."}{" "}
        Your own NPS deposit counts only in the old regime.
      </>,
    ],
    ["File the ITR on time", <>By 31 July {y}, or 31 August {y} with business or F&amp;O income and no audit. Only then can unused losses be carried forward, and the old regime chosen.</>],
    [
      "Stop unneeded TDS on interest",
      <>
        Form 121 (it replaced 15G and 15H) tells the bank not to deduct TDS. It is allowed only if your tax for the whole year will be nil.{" "}
        {next.tax === 0 ? `By this estimate it could be for FY ${nextFy(fy)}, if you book no taxable gains.` : `By this estimate it will not be nil in FY ${nextFy(fy)}.`}
        {c[c.better].totalTax > 0 && " This year it is not nil, so do not give it."}
      </>,
    ],
  ];
  return (
    <Card title="Legal ways to save tax">
      <ul className="flex flex-col gap-3 text-sm">
        {ways.map(([title, text]) => (
          <li key={title}>
            <b>{title}</b>
            <span className="block opacity-80">{text}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 rounded-lg bg-red-100 p-3 text-sm text-red-900">
        <b>Never do these</b>
        <ul className="mt-1 list-disc pl-5">
          <li>Claim rent, donations, insurance or investments you did not pay for.</li>
          <li>Leave out interest, dividends or sales. The tax department sees them in your AIS.</li>
          <li>Give a wrong Form 121 to the bank.</li>
          <li>Move money to your spouse or minor child to hide income. Income from it is usually added back to yours.</li>
        </ul>
      </div>
    </Card>
  );
}
