"use client";

import { compareRegimes, formatINR, toPaise } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ResultCard } from "@/components/tax-calculator";
import {
  Card,
  ErrorNote,
  Field,
  btnCls,
  ghostBtnCls,
  inputCls,
} from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import {
  SECTIONS,
  loadTaxData,
  type Section,
  type TaxData,
} from "@/lib/tax-data";
import { incomeHeads } from "@/lib/tax-heads";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { deductionsBulk } from "@/lib/bulk";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

function Line({
  label,
  value,
  href,
}: {
  label: string;
  value: number;
  href?: string;
}) {
  return (
    <div className="flex justify-between gap-3 py-1 text-sm">
      <span className="opacity-80">
        {label}{" "}
        {href && (
          <Link href={href} className="text-xs underline">
            edit
          </Link>
        )}
      </span>
      <span className={`tabular-nums ${value < 0 ? "text-red-600" : ""}`}>
        {inr(value)}
      </span>
    </div>
  );
}

const formatRs = (n: number) => formatINR(toPaise(n));

/** Where interest and dividend came from, since the same money can be in several places. */
function OtherIncomeNote({ data }: { data: TaxData }) {
  const d = data.dividendIncome;
  const i = data.interestIncome;
  const unsure = d.unsure + i.unsure;
  if (!d.total && !i.total && !data.otherTds) return null;
  return (
    <div className="pb-1 text-xs opacity-70">
      <p>
        Interest: bank entries {inr(i.raw.bank)}, AIS {inr(i.raw.ais)}
        {i.expected >= 1 && <>, still to come on saved FDs {inr(i.expected)}</>}.
        Dividend: Dividend page {inr(d.raw.page)}, bank entries{" "}
        {inr(d.raw.bank)}, AIS {inr(d.raw.ais)}. The same money is counted once.
        {data.otherTds > 0 && <> TDS on these: {inr(data.otherTds)}{i.expectedTds >= 1 && ` (${inr(i.expectedTds)} of it still to be cut by banks)`}.</>}{" "}
        <Link href="/app/ais" className="underline">
          {data.ais ? "See AIS" : "Add your AIS"}
        </Link>
      </p>
      {unsure >= 1 && (
        <p className="text-amber-700 dark:text-amber-400">
          {inr(unsure)} in the AIS could not be matched by name with your
          entries, so it was taken as the same money.{" "}
          <Link href="/app/ais" className="underline">
            Check the names
          </Link>
        </p>
      )}
    </div>
  );
}

export default function MyTaxPage() {
  const [fy, setFy] = useState(fyOf(today()));
  const [annualise, setAnnualise] = useState(true);
  const [data, setData] = useState<TaxData | null>(null);
  const [form, setForm] = useState<{
    section: Section;
    description: string;
    amount: string;
  }>({ section: "80C", description: "", amount: "" });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await loadTaxData(fy, annualise));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [fy, annualise]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data when the year changes
    void load();
  }, [load]);

  async function addDeduction(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = toPaise(form.amount);
    if (!(amount > 0)) return setError("Please enter an amount.");
    const { error } = await db()
      .from("tax_deductions")
      .insert({
        user_id: await userId(),
        tax_year: fy,
        section: form.section,
        description: form.description || null,
        amount_paise: amount,
      });
    if (error) return setError(error.message);
    setForm({ ...form, description: "", amount: "" });
    await load();
  }

  async function removeDeduction(id: string) {
    const { error } = await db().from("tax_deductions").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  const thisFy = fyOf(today());
  const years = [thisFy, fyOf(`${Number(thisFy.slice(0, 4)) - 1}-06-01`)];
  if (!data)
    return error ? (
      <ErrorNote error={error} />
    ) : (
      <p className="text-sm opacity-60">Loading...</p>
    );

  const result = compareRegimes(data.input);
  const best = result[result.better];
  const due = best.totalTax - data.tdsPaid - data.otherTds - data.taxPaid;
  const i = data.input;
  const d = i.deductions ?? {};
  const cf = best.carryForward;
  const bfUsed = best.broughtForwardUsed;
  const bfTotal =
    bfUsed.stcl + bfUsed.ltcl + bfUsed.speculative + bfUsed.nonSpeculative;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">My tax</h1>
        <div className="flex gap-2">
          <select
            aria-label="Financial year"
            className={`${inputCls} !w-36`}
            value={fy}
            onChange={(e) => setFy(e.target.value)}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                FY {y}
              </option>
            ))}
          </select>
          <Link href="/app/tax-plan" className={btnCls}>
            Tax plan
          </Link>
        </div>
      </div>
      <p className="text-sm opacity-70">
        Built automatically from your payslips, trades, dividends, bank entries
        and AIS.{" "}
        <Link href="/tax" className="underline">
          Use the calculator to try your own numbers
        </Link>
        .
      </p>
      <ErrorNote error={error} />
      {data.unsorted >= 1 && (
        <p className="rounded-lg bg-amber-500/15 p-2 text-sm">
          {inr(data.unsorted)} received in your accounts is not sorted yet, so
          it is not in this tax.{" "}
          <Link href="/app/income" className="underline">
            Say what it is
          </Link>
        </p>
      )}
      <p className="text-xs opacity-60">
        Salary source:{" "}
        {data.salarySource === "form16" ? (
          <>Form 16 ({data.form16.map((f) => f.employer).join(", ")})</>
        ) : data.salarySource === "payslips" ? (
          <>payslips ({data.months} months)</>
        ) : (
          <>none yet</>
        )}
        .{" "}
        <Link href="/app/form16" className="underline">
          Import Form 16
        </Link>{" "}
        ·{" "}
        <Link href="/app/losses" className="underline">
          Past losses
        </Link>
      </p>

      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="text-xs opacity-60">Regime with lower tax</p>
            <p className="text-xl font-semibold">
              {result.better === "new" ? "New regime" : "Old regime"}
            </p>
            <p className="text-xs opacity-60">
              {inr(result.saving)} less than the other
            </p>
          </div>
          <div>
            <p className="text-xs opacity-60">Total tax for the year</p>
            <p className="text-xl font-semibold tabular-nums">
              {inr(best.totalTax)}
            </p>
          </div>
          <div>
            <p className="text-xs opacity-60">
              {due >= 0 ? "Still payable after TDS" : "Expected refund"}
            </p>
            <p
              className={`text-xl font-semibold tabular-nums ${due > 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}`}
            >
              {inr(Math.abs(due))}
            </p>
            <p className="text-xs opacity-60">
              TDS deducted: {inr(data.tdsPaid + data.otherTds)}
              {data.taxPaid > 0 && <> · Tax paid: {inr(data.taxPaid)}</>} ·{" "}
              <Link href="/app/advance-tax" className="underline">
                Advance tax
              </Link>
            </p>
          </div>
        </div>
      </Card>

      <Card
        title={`Income under each head (${best.regime} regime, as in the ITR)`}
      >
        <div className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-2">
          {incomeHeads(data, best.regime).map((h) => (
            <div key={h.id}>
              <p className="flex justify-between font-medium">
                <span>{h.title}</span>
                <span className="tabular-nums">{formatRs(h.total)}</span>
              </p>
              {h.lines.length === 0 && (
                <p className="text-xs opacity-70">Nothing this year</p>
              )}
              {h.lines.map((l, k) => (
                <p
                  key={k}
                  className="flex justify-between gap-2 text-xs opacity-75"
                >
                  <span>
                    {l.label}
                    {l.note && <span className="opacity-90"> · {l.note}</span>}
                  </span>
                  <span className="tabular-nums">{formatRs(l.value)}</span>
                </p>
              ))}
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs opacity-60">
          Before setting off losses and before Chapter VI-A deductions. Rent,
          freelance, business and other income come from bank entries as sorted
          on{" "}
          <Link href="/app/income" className="underline">
            Sort income
          </Link>
          ; interest with FD/RD in its description counts as deposit interest.
        </p>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Income">
          <Line
            label={`Salary (${data.months} payslip${annualise && data.months > 0 && data.months < 12 ? ", projected to 12 months" : ""})`}
            value={i.salary}
            href="/app/salary"
          />
          {data.months > 0 && data.months < 12 && (
            <label className="flex items-center gap-2 py-1 text-xs opacity-80">
              <input
                type="checkbox"
                checked={annualise}
                onChange={(e) => setAnnualise(e.target.checked)}
              />
              Assume the same salary for the remaining months
            </label>
          )}
          {data.months === 0 && (
            <p className="text-xs text-amber-700">
              Add payslips on the Salary page to include your salary.
            </p>
          )}
          <Line label="Dividend" value={data.dividends} href="/app/dividends" />
          <Line
            label="Interest"
            value={data.interest}
          />
          <OtherIncomeNote data={data} />
          {data.receipts.other > 0 && (
            <Line label="Other taxable income" value={data.receipts.other} href="/app/income" />
          )}
          <Line
            label="Shares STCG"
            value={i.stcgEquity ?? 0}
            href="/app/portfolio"
          />
          <Line
            label="Shares LTCG"
            value={i.ltcgEquity ?? 0}
            href="/app/portfolio"
          />
          {data.otherRealised.length > 0 && (
            <>
              <Line label="Gold, silver, overseas funds and bonds STCG (slab)" value={i.stcgOther ?? 0} href="/app/portfolio" />
              <Line label="Gold, silver, overseas funds and bonds LTCG" value={i.ltcgOther ?? 0} href="/app/portfolio" />
            </>
          )}
          <Line label="Intraday" value={i.intradayIncome ?? 0} />
          <Line label="F&O" value={i.fnoIncome ?? 0} />
        </Card>
        <AddCard title="Deductions (old regime only)">
          <Line
            label="80C (includes PF and home loan principal)"
            value={d.sec80C ?? 0}
          />
          <Line label="80D" value={d.sec80D ?? 0} />
          <Line label="80CCD(1B) NPS" value={d.sec80CCD1B ?? 0} />
          <Line label="HRA exemption" value={d.hraExemption ?? 0} />
          <Line
            label="Home loan interest (incl. Loans page)"
            value={d.homeLoanInterest ?? 0}
            href="/app/loans"
          />
          {(d.sec80E ?? 0) > 0 && (
            <Line
              label="80E education loan interest"
              value={d.sec80E ?? 0}
              href="/app/loans"
            />
          )}
          <Line label="Professional tax" value={d.professionalTax ?? 0} />
          <form
            onSubmit={addDeduction}
            className="mt-3 grid gap-2 lg:grid-cols-[1fr_1fr_7rem_auto]"
          >
            <Field label="Section">
              <select
                className={inputCls}
                value={form.section}
                onChange={(e) =>
                  setForm({ ...form, section: e.target.value as Section })
                }
              >
                {SECTIONS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Description">
              <input
                className={inputCls}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="ELSS SIP"
              />
            </Field>
            <Field label="₹">
              <input
                inputMode="decimal"
                className={inputCls}
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </Field>
            <div className="flex items-end">
              <button className={btnCls}>Add</button>
            </div>
          </form>
          {data.deductions.length > 0 && (
            <ul className="mt-2 divide-y divide-black/5 text-sm dark:divide-white/10">
              {data.deductions.map((x) => (
                <li
                  key={x.id}
                  className="flex items-center justify-between gap-2 py-1.5"
                >
                  <span>
                    <span className="text-xs opacity-60">{x.section}</span>{" "}
                    {x.description}
                  </span>
                  <span className="flex items-center gap-2 tabular-nums">
                    {inr(x.amount_paise / 100)}
                    <button
                      className={ghostBtnCls}
                      onClick={() => removeDeduction(x.id)}
                    >
                      Remove
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </AddCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <ResultCard
          title="New regime"
          r={result.new}
          best={result.better === "new"}
        />
        <ResultCard
          title="Old regime"
          r={result.old}
          best={result.better === "old"}
        />
      </div>
      {bfTotal > 0 && (
        <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          Earlier years&apos; losses used this year: short-term{" "}
          {inr(bfUsed.stcl)}, long-term {inr(bfUsed.ltcl)}, F&amp;O{" "}
          {inr(bfUsed.nonSpeculative)}, intraday {inr(bfUsed.speculative)}.
        </p>
      )}
      {data.pastLosses.expired.length > 0 && (
        <p className="text-xs text-red-600">
          {data.pastLosses.expired.length} past loss entr
          {data.pastLosses.expired.length === 1 ? "y has" : "ies have"} expired
          and cannot be used now.{" "}
          <Link href="/app/losses" className="underline">
            See Past losses
          </Link>
          .
        </p>
      )}
      {(cf.intraday > 0 || cf.fno > 0 || cf.capital > 0) && (
        <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          Loss to carry forward to future years: short-term capital{" "}
          {inr(cf.stcl)}, long-term capital {inr(cf.ltcl)}, F&amp;O{" "}
          {inr(cf.fno)}, intraday {inr(cf.intraday)}. You must file your ITR by
          the due date to claim this. Add it in Past losses next year.
        </p>
      )}
      <p className="text-xs opacity-60">
        An estimate, not tax advice. Please confirm brokerage and charges, the
        past losses you entered, and the exact 80C/80D limits with a CA.
      </p>
      <BulkUpload {...deductionsBulk()} onDone={() => void load()} />
    </div>
  );
}
