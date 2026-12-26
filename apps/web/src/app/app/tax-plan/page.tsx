"use client";

import { advanceTax, applyPlan, compareRegimes, formatINR, RULES, taxPlan, toPaise, type PlanKey, type TaxResult } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import HarvestPanel, { useHarvest, usePrices } from "@/components/harvest-panel";
import { Bar, Card, ErrorNote, ghostBtnCls, inputCls } from "@/components/ui";
import { db, fyOf, today } from "@/lib/db";
import { loadPlanBase, savePlan, type PlanBase } from "@/lib/tax-data";

const inr = (n: number) => formatINR(toPaise(Math.round(n)));
const nice = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const LIMIT = RULES.new.rebateIncomeLimit;

/** A plan figure: the automatic value until the user types one. Saved on leaving the box. */
function Figure({ label, hint, auto, typed, onSave }: { label: string; hint: React.ReactNode; auto: number; typed: number | undefined; onSave: (v: number | null) => Promise<void> }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(Math.round(typed ?? auto));
  async function commit() {
    if (text === null) return;
    const v = text === "" ? null : Number(text);
    if (v !== (typed ?? null) && !(typed === undefined && v === Math.round(auto))) await onSave(v);
    setText(null);
  }
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex flex-col gap-1">
        <span className="opacity-80">{label}</span>
        <input inputMode="numeric" className={inputCls} value={shown} onChange={(e) => setText(e.target.value.replace(/\D/g, ""))} onBlur={() => void commit()} />
      </label>
      <span className="text-xs opacity-70">
        {typed !== undefined ? (
          <>
            Your figure.{" "}
            <button className="underline" onClick={() => void onSave(null)}>
              Use automatic ({inr(auto)})
            </button>
          </>
        ) : (
          hint
        )}
      </span>
    </div>
  );
}

function Computation({ rows }: { rows: [string, number, number, ("total" | "minus")?][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs opacity-60">
          <tr>
            <th className="py-1">Step</th>
            <th className="text-right">New regime</th>
            <th className="text-right">Old regime</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, n, o, kind]) => (
            <tr key={label} className={`border-t border-black/5 dark:border-white/10 ${kind === "total" ? "font-semibold" : ""}`}>
              <td className="py-1 pr-2">{label}</td>
              {[n, o].map((v, k) => (
                <td key={k} className="text-right whitespace-nowrap tabular-nums">
                  {kind === "minus" && v > 0 ? "− " : ""}
                  {inr(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TaxPlanPage() {
  const fy = fyOf(today());
  const [base, setBase] = useState<PlanBase | null>(null);
  const [payments, setPayments] = useState<{ date: string; amount: number }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [b, p] = await Promise.all([loadPlanBase(fy), db().from("tax_payments").select("paid_on,amount_paise").eq("fy", fy)]);
    setBase(b);
    // The payments table is missing on older setups; then nothing has been recorded.
    setPayments((p.data ?? []).map((x) => ({ date: x.paid_on as string, amount: Number(x.amount_paise) / 100 })));
  }, [fy]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    load().catch((e) => setError((e as Error).message));
  }, [load]);

  const input = useMemo(() => (base ? applyPlan(base.auto, base.plan) : null), [base]);
  const { prices, setPrices, error: priceError } = usePrices(base?.data ?? null);
  const report = useHarvest(base?.data ?? null, prices, input);

  if (!base || !input) return error ? <ErrorNote error={error} /> : <p className="text-sm opacity-60">Loading...</p>;

  async function save(key: PlanKey, v: number | null) {
    setError(null);
    try {
      await savePlan(fy, key, v);
      setBase((b) => {
        if (!b) return b;
        const plan = { ...b.plan };
        if (v === null) delete plan[key];
        else plan[key] = v;
        return { ...b, plan };
      });
    } catch (e) {
      setError(`Could not save: ${(e as Error).message}`);
    }
  }

  const { data, auto, plan } = base;
  const c = compareRegimes(input);
  const best = c[c.better];
  const p = taxPlan(input);
  const tds = plan.tds ?? base.tds;
  const adv = advanceTax(Number(fy.slice(0, 4)), best.totalTax - tds, payments, today());
  const due = best.totalTax - tds - adv.totalPaid;
  const lossSaving = report ? report.baseTax - report.taxAfterLosses : 0;
  const freeGain = report?.gains.reduce((n, g) => n + g.gain, 0) ?? 0;
  const noSalary = input.salary === 0;
  const both = (f: (r: TaxResult) => number): [number, number] => [f(c.new), f(c.old)];
  const cf = best.carryForward;

  const steps: { title: string; text: React.ReactNode; saves?: number }[] = [];
  if (lossSaving > 0)
    steps.push({ title: "Book losses", saves: lossSaving, text: <>Sell {report!.losses.length === 1 ? "the holding" : `the ${report!.losses.length} holdings`} listed under tax loss harvesting below.</> });
  if (c.better === "new" && p.rebateRoom < 0 && best.rebate < best.slabTax)
    steps.push({
      title: "Bring income back to ₹12 lakh",
      text: <>You are {inr(-p.rebateRoom)} over the limit, so slab tax applies. Capital gains count towards it, so avoid booking more gains this year.</>,
    });
  if (c.better === "new" && p.rebateRoom >= 0 && p.rebateRoom < 150_000)
    steps.push({ title: "Stay under ₹12 lakh", text: <>Only {inr(p.rebateRoom)} of room is left. Just above the limit, almost every extra rupee of salary, interest or gain goes in tax.</> });
  if (freeGain > 0) steps.push({ title: "Book tax-free gains", text: <>Up to {inr(freeGain)} of long-term gain can be booked with no extra tax. Do this in March, once the year&apos;s salary and interest are known. The list is below.</> });
  if (!noSalary)
    steps.push(
      p.oldIfMaxed.beatsNew
        ? {
            title: "Compare the old regime",
            saves: best.totalTax - p.oldIfMaxed.tax,
            text: (
              <>
                With {inr(p.oldIfMaxed.extra80C)} more in 80C and {inr(p.oldIfMaxed.extraNps)} in your own NPS, old regime tax would be {inr(p.oldIfMaxed.tax)}. That money is locked in, so
                decide on more than the tax.
              </>
            ),
          }
        : {
            title: "No need to invest only to save tax",
            text: (
              <>
                Even with 80C and NPS filled to the limit, the old regime would cost {inr(p.oldIfMaxed.tax)} against {inr(c.new.totalTax)} in the new one.
              </>
            ),
          },
    );
  if (adv.needed && adv.next && adv.totalPaid < adv.next.dueAmount)
    steps.push({
      title: `Pay advance tax by ${nice(adv.next.due)}`,
      text: (
        <>
          {inr(adv.next.dueAmount - adv.totalPaid)}. See <Link href="/app/advance-tax" className="underline">Advance tax</Link>.
        </>
      ),
    });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Tax plan (FY {fy})</h1>
        <p className="text-sm opacity-70">This year&apos;s tax calculation, what to do before 31 March, and tax loss harvesting.</p>
      </div>
      <ErrorNote error={error ?? priceError} />
      {noSalary && (
        <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          No salary found, so the figures below are incomplete. Type your full-year salary below, or add payslips on the{" "}
          <Link href="/app/salary" className="underline">Salary</Link> page.
        </p>
      )}
      {data.unmatched > 0 && (
        <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          {data.unmatched} sale{data.unmatched > 1 ? "s" : ""} this year {data.unmatched > 1 ? "have" : "has"} no matching purchase, so that profit is not counted yet. Add the purchase on the{" "}
          <Link href="/app/portfolio" className="underline">Portfolio</Link> page.
        </p>
      )}

      <Card>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-xs opacity-70">Estimated tax for the year</p>
            <p className="text-2xl font-semibold tabular-nums">{inr(best.totalTax)}</p>
            <p className="text-xs opacity-70">
              {c.better === "new" ? "New" : "Old"} regime, {c.saving > 0 ? `${inr(c.saving)} less than the other` : "same as the other"}
            </p>
          </div>
          <div>
            <p className="text-xs opacity-70">{due >= 0 ? "Still to pay" : "Expected refund"}</p>
            <p className={`text-2xl font-semibold tabular-nums ${due > 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}`}>{inr(Math.abs(due))}</p>
            <p className="text-xs opacity-70">
              After TDS {inr(tds)}
              {adv.totalPaid > 0 && <> and tax paid {inr(adv.totalPaid)}</>}
            </p>
          </div>
          <div>
            <p className="text-xs opacity-70">Can be saved by booking losses</p>
            <p className="text-2xl font-semibold tabular-nums">{report ? inr(lossSaving) : "..."}</p>
            <p className="text-xs opacity-70">Last day 31 March {Number(fy.slice(0, 4)) + 1}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-1">
          <Bar value={c.new.rebateIncome} max={LIMIT} />
          <p className="text-xs opacity-80">
            Income {inr(c.new.rebateIncome)} of the ₹12 lakh limit (new regime).{" "}
            {p.rebateRoom >= 0 ? <>{inr(p.rebateRoom)} left before slab tax starts.</> : <>Over by {inr(-p.rebateRoom)}.</>} All capital gains count here, also the tax-free ones.
          </p>
        </div>
      </Card>

      <Card title="What to do before 31 March">
        <ol className="flex flex-col gap-3 text-sm">
          {steps.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs font-semibold text-white">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <b>{s.title}</b>
                {s.saves ? <span className="ml-2 whitespace-nowrap text-emerald-700 dark:text-emerald-400">saves {inr(s.saves)}</span> : null}
                <span className="block opacity-80">{s.text}</span>
              </span>
            </li>
          ))}
          {steps.length === 0 && <li className="opacity-70">Nothing to do right now.</li>}
        </ol>
      </Card>

      <Card title="Full-year income">
        <p className="mb-3 text-sm opacity-80">Check these for April to March. Type your own figure where the automatic one is wrong; it is saved for this year.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Figure
            label="Gross salary (₹)"
            auto={auto.salary}
            typed={plan.salary}
            onSave={(v) => save("salary", v)}
            hint={
              base.salaryFromLastYear
                ? "Last year's salary, because no payslip of this year was found."
                : data.salarySource === "form16"
                  ? "From Form 16."
                  : data.salarySource === "payslips"
                    ? `From ${data.months} payslip${data.months > 1 ? "s" : ""}${data.months < 12 ? ", projected to 12 months" : ""}.`
                    : "No payslip found."
            }
          />
          <Figure
            label="Interest, dividend and other income (₹)"
            auto={auto.otherIncome ?? 0}
            typed={plan.otherIncome}
            onSave={(v) => save("otherIncome", v)}
            hint="Found in bank entries, dividends and the AIS, plus the full-year interest of the FDs you saved. A figure typed here replaces all of it."
          />
          <Figure
            label="TDS for the full year (₹)"
            auto={base.tds}
            typed={plan.tds}
            onSave={(v) => save("tds", v)}
            hint="Found so far in payslips, Form 16, dividends and the AIS, plus what banks will cut on saved FDs."
          />
          <Figure
            label="Employer's NPS contribution in salary (₹)"
            auto={0}
            typed={plan.employerNps}
            onSave={(v) => save("employerNps", v)}
            hint="Leave 0 if you have GPF. Deducted in both regimes, up to 14% of basic + DA for government staff."
          />
        </div>
      </Card>

      <Card title="Tax calculation" right={<Link href="/app/tax" className={ghostBtnCls}>Details</Link>}>
        <Computation
          rows={[
            ["Gross salary", input.salary, input.salary],
            ["Interest, dividend and other income", input.otherIncome ?? 0, input.otherIncome ?? 0],
            ["Income at slab rates, after deductions and losses", ...both((r) => r.slabIncome)],
            ["Short-term gain on shares, taxed at 20%", ...both((r) => r.stcgTaxable)],
            ["Long-term gain on shares above ₹1.25 lakh, taxed at 12.5%", ...both((r) => r.ltcgTaxable)],
            ["Long-term gain on gold, overseas funds and bonds, taxed at 12.5%", ...both((r) => r.ltcgOtherTaxable)],
            ["Tax on slab income", ...both((r) => r.slabTax)],
            ["Tax on gains", ...both((r) => r.stcgTax + r.ltcgTax + r.ltcgOtherTax)],
            ["87A rebate", ...both((r) => r.rebate), "minus"],
            ["Surcharge and 4% cess", ...both((r) => r.surcharge + r.cess)],
            ["Total tax", ...both((r) => r.totalTax), "total"],
          ]}
        />
        <p className="mt-3 text-sm">
          Gains booked so far, before set-off: shares and equity funds short term {inr(input.stcgEquity ?? 0)}, long term {inr(input.ltcgEquity ?? 0)}; gold, overseas funds and bonds
          short term {inr(input.stcgOther ?? 0)}, long term {inr(input.ltcgOther ?? 0)}.
        </p>
        {(cf.capital > 0 || cf.fno > 0 || cf.intraday > 0) && (
          <p className="mt-2 text-sm">
            Loss to carry forward: capital {inr(cf.capital)}, F&amp;O {inr(cf.fno)}, intraday {inr(cf.intraday)}. File your ITR on time to keep it.
          </p>
        )}
      </Card>

      {report && prices ? (
        <HarvestPanel data={data} report={report} prices={prices} setPrices={setPrices} />
      ) : (
        !priceError && <p className="text-sm opacity-60">Loading today&apos;s prices...</p>
      )}
      <p className="text-xs opacity-60">An estimate for a resident below 60, not tax advice. Please confirm with a CA before you file.</p>
    </div>
  );
}
