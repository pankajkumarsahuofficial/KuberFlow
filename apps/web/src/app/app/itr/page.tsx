"use client";

import {
  ITR_QUARTERS,
  ITR_DUE_DATES_2026,
  RULES,
  byQuarter,
  chooseItr,
  compareRegimes,
  schedule112A,
  schedule112ACsv,
} from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Card,
  ErrorNote,
  btnCls,
  ghostBtnCls,
  inputCls,
} from "@/components/ui";
import { fyOf, today } from "@/lib/db";
import { loadTaxData, type TaxData } from "@/lib/tax-data";
import { ItrFile } from "@/components/itr-file";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

function Row({
  label,
  value,
  note,
}: {
  label: string;
  value: number | string;
  note?: string;
}) {
  return (
    <div className="flex justify-between gap-3 border-t border-black/5 py-1.5 text-sm first:border-0 dark:border-white/10">
      <span>
        {label}{" "}
        {note && <span className="block text-xs opacity-60">{note}</span>}
      </span>
      <span className="tabular-nums">
        {typeof value === "number" ? inr(value) : value}
      </span>
    </div>
  );
}

function Quarters({ values }: { values: number[] }) {
  return (
    <div className="mt-2 grid grid-cols-5 gap-1 text-center text-xs">
      {ITR_QUARTERS.map((q, i) => (
        <div key={q} className="rounded bg-black/5 p-1 dark:bg-white/10">
          <div className="opacity-60">{q}</div>
          <div className="tabular-nums">{inr(values[i] ?? 0)}</div>
        </div>
      ))}
    </div>
  );
}

export default function ItrPage() {
  const thisFy = fyOf(today());
  const lastFy = fyOf(`${Number(thisFy.slice(0, 4)) - 1}-06-01`);
  // All through a year the return to file or to correct is last year's.
  const [fy, setFy] = useState(lastFy);
  const [data, setData] = useState<TaxData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadTaxData(fy, false)
      .then((d) => live && setData(d))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [fy]);

  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm opacity-60">Loading...</p>;

  const startYear = Number(fy.slice(0, 4));
  const i = data.input;
  const result = compareRegimes(i);
  // The file with the official format exists only for AY 2026-27; other years show the figures to type in.
  const hasFile = fy === "2025-26";
  // After the due date a return can only be in the new regime.
  const oldClosed = hasFile && today() > ITR_DUE_DATES_2026["ITR-3"];
  const regime = oldClosed ? "new" : result.better;
  const r = result[regime];
  const choice = chooseItr(
    {
      totalIncome: r.totalIncome,
      stcg: i.stcgEquity ?? 0,
      ltcg: i.ltcgEquity ?? 0,
      hasOtherGains: data.otherRealised.length > 0 || data.debtMfGain !== 0,
      intraday: i.intradayIncome ?? 0,
      fno: i.fnoIncome ?? 0,
      hasBusinessTrades: data.hasBusinessTrades,
      hasCarryForward:
        r.carryForward.capital > 0 ||
        r.carryForward.fno > 0 ||
        r.carryForward.intraday > 0 ||
        data.pastLosses.live.length > 0,
      presumptive: i.businessIncome ?? 0,
    },
    startYear,
  );
  const capSale = data.realised
    .filter((g) => g.bucket !== "INTRADAY")
    .reduce((n, g) => n + g.sellValue, 0);
  const rows112A = schedule112A(
    data.realised,
    data.names,
    capSale > 0 ? data.charges.deductible.DELIVERY / capSale : 0,
  );
  const exactNote = (b: "DELIVERY" | "INTRADAY" | "FUTURES" | "OPTIONS") =>
    data.charges.exact[b] !== undefined
      ? "from your broker report"
      : "estimated";
  const stcgQ = byQuarter(
    data.realised.filter((g) => g.bucket === "STCG"),
    (g) => g.sellDate,
    (g) => g.gain,
  );
  const ltcgQ = byQuarter(
    data.realised.filter((g) => g.bucket === "LTCG"),
    (g) => g.sellDate,
    (g) => g.gain,
  );
  const divQ = byQuarter(
    data.dividendRows,
    (d) => d.pay_date,
    (d) => d.gross,
  );
  const aisDividend = data.dividendRows
    .filter((d) => d.from === "ais")
    .reduce((n, d) => n + d.gross, 0);
  const std = RULES[regime].standardDeduction;
  const d = i.deductions ?? {};
  const tdsTotal = data.tdsPaid + data.otherTds;
  const due = r.totalTax - tdsTotal - data.taxPaid;

  function download112A() {
    const blob = new Blob([schedule112ACsv(rows112A)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `schedule-112A-FY${fy}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h1 className="text-2xl font-semibold">ITR filing</h1>
        <div className="flex gap-2">
          <select
            aria-label="Financial year"
            className={`${inputCls} !w-36`}
            value={fy}
            onChange={(e) => setFy(e.target.value)}
          >
            {[thisFy, lastFy].map((y) => (
              <option key={y} value={y}>
                FY {y}
              </option>
            ))}
          </select>
          <button className={ghostBtnCls} onClick={() => window.print()}>
            Print / PDF
          </button>
        </div>
      </div>
      <h1 className="hidden text-xl font-semibold print:block">
        KuberFloww ITR summary, FY {fy}
      </h1>

      <p className="rounded-lg bg-black/5 p-3 text-sm dark:bg-white/10 print:hidden">
        KuberFloww picks the form, fills its schedules and makes the file. You
        log in, upload and verify it yourself on{" "}
        <a
          href="https://www.incometax.gov.in"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          incometax.gov.in
        </a>
        . Filing directly from the app needs ERI registration with the Income
        Tax Department, which we do not have yet.
      </p>

      {data.unmatched > 0 && (
        <p className="rounded-lg bg-amber-100 p-2 text-sm text-amber-900 print:hidden">
          {data.unmatched} sell trades have no matching buy. Please import
          earlier years’ tradebooks too, or capital gains will be wrong.
        </p>
      )}

      <Card>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <p className="text-xs opacity-60">Your form</p>
            <p className="text-2xl font-semibold">{choice.form}</p>
          </div>
          <div>
            <p className="text-xs opacity-60">Regime</p>
            <p className="text-lg font-semibold">
              {regime === "new" ? "New (default)" : "Old"}
            </p>
            <p className="text-xs opacity-60">
              {oldClosed ? "The old regime closed on the due date" : `${inr(result.saving)} less than the other`}
            </p>
          </div>
          <div>
            <p className="text-xs opacity-60">Due date</p>
            <p className="text-lg font-semibold">{choice.dueDate}</p>
          </div>
          {!hasFile && (
          <div>
            <p className="text-xs opacity-60">
              {due >= 0 ? "Balance payable" : "Refund"}
            </p>
            <p
              className={`text-lg font-semibold tabular-nums ${due > 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}`}
            >
              {inr(Math.abs(due))}
            </p>
          </div>
          )}
        </div>
        <p className="mt-2 text-sm opacity-80">{choice.why}</p>
        {regime === "old" && choice.form === "ITR-3" && (
          <p className="mt-1 text-xs text-amber-700">
            To choose the old regime in ITR-3, you must file Form 10-IEA before
            the due date.
          </p>
        )}
        {data.fnoTurnover > 100_000_000 && (
          <p className="mt-1 text-xs text-amber-700">
            F&amp;O turnover is above ₹10 crore, so a tax audit may apply.
            Please speak to a CA.
          </p>
        )}
      </Card>

      {hasFile ? (
        <div className="print:hidden">
          <ItrFile
            form={choice.form}
            fy={fy}
            data={data}
            regime={regime}
            rows112A={rows112A}
            expenseRate={capSale > 0 ? data.charges.deductible.DELIVERY / capSale : 0}
          />
        </div>
      ) : (
        <p className="rounded-lg bg-black/5 p-3 text-sm dark:bg-white/10">
          The forms for FY {fy} are not published yet, so there is no file to download. The schedules below fill up through the year.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {!hasFile && (
          <>
        <Card title="Schedule S: Salary">
          <Row
            label={
              data.salarySource === "form16"
                ? "Gross salary (from Form 16)"
                : "Gross salary (from payslips)"
            }
            value={i.salary}
            note={
              data.salarySource === "form16"
                ? data.form16.map((f) => f.employer).join(", ")
                : `${data.months} payslips found${data.months < 12 ? ". Import Form 16 for exact figures." : ""}`
            }
          />
          <Row label="Standard deduction" value={-std} />
          {regime === "old" && (
            <Row label="Professional tax" value={-(d.professionalTax ?? 0)} />
          )}
          {regime === "old" && (d.hraExemption ?? 0) > 0 && (
            <Row
              label="HRA exemption (sec 10)"
              value={-(d.hraExemption ?? 0)}
            />
          )}
          <Row label="TDS on salary (Form 16)" value={data.tdsPaid} />
        </Card>

        <Card title="Schedule OS: Other sources">
          <Row label="Dividend" value={data.dividends} />
          <Row label="Interest" value={data.interest} />
          <Row label="TDS on dividend" value={data.dividendIncome.tds} />
          <Row label="TDS on interest" value={data.interestIncome.tds} />
          {data.dividends > 0 && (
            <>
              <p className="mt-2 text-xs opacity-60">
                Dividend by quarter (the form asks for this separately):
              </p>
              <Quarters values={divQ} />
              {aisDividend >= 1 && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  {inr(aisDividend)} is only in the AIS, which gives no payment
                  date, so it is in the last period. Check it before filing.
                </p>
              )}
            </>
          )}
        </Card>
          </>
        )}

        {data.otherRealised.length > 0 && (
          <Card title="Schedule CG: Gold, silver, overseas funds and bonds">
            <Row label="Short term (slab rate)" value={i.stcgOther ?? 0} />
            <Row label="Long term, sec 112 (12.5%, no exemption)" value={i.ltcgOther ?? 0} />
          </Card>
        )}

        {i.stcgEquity || i.ltcgEquity ? (
          <Card title="Schedule CG: Capital gains (shares)">
            <Row label="STCG sec 111A (20%)" value={i.stcgEquity ?? 0} />
            <Quarters values={stcgQ} />
            <div className="mt-3" />
            <Row
              label="LTCG sec 112A (12.5%, ₹1.25L exempt)"
              value={i.ltcgEquity ?? 0}
            />
            <Quarters values={ltcgQ} />
            <Row
              label="Transfer costs deducted (brokerage etc., not STT)"
              value={data.charges.deductible.DELIVERY}
              note={exactNote("DELIVERY")}
            />
            <p className="mt-2 text-xs opacity-60">
              Your broker’s capital gains report has the full list of sale
              values and costs. Please match with it.
            </p>
          </Card>
        ) : null}

        {choice.form === "ITR-3" && (
          <Card title="Schedule BP: Trading (business)">
            <Row
              label="F&O net profit/loss (non-speculative)"
              value={i.fnoIncome ?? 0}
            />
            <Row
              label="F&O turnover"
              value={data.fnoTurnover}
              note="Sum of absolute profit or loss of every trade"
            />
            <Row
              label="Intraday net (speculative)"
              value={i.intradayIncome ?? 0}
            />
            <Row
              label="Charges already deducted above (incl. STT)"
              value={
                data.charges.deductible.FUTURES +
                data.charges.deductible.OPTIONS +
                data.charges.deductible.INTRADAY
              }
              note={exactNote("OPTIONS")}
            />
            <p className="mt-2 text-xs opacity-60">
              In the no-account case these numbers go into &quot;Profit and
              Loss&quot; and &quot;Trading Account&quot;. Brokerage and STT are
              already deducted in the figures above.
            </p>
          </Card>
        )}

        {regime === "old" && (
          <Card title="Schedule VI-A: Deductions">
            <Row label="80C" value={Math.min(d.sec80C ?? 0, 150_000)} />
            <Row label="80D" value={d.sec80D ?? 0} />
            <Row
              label="80CCD(1B)"
              value={Math.min(d.sec80CCD1B ?? 0, 50_000)}
            />
            <Row
              label="Home loan interest (24b)"
              value={Math.min(d.homeLoanInterest ?? 0, 200_000)}
            />
            {(d.sec80E ?? 0) > 0 && (
              <Row label="80E education loan interest" value={d.sec80E ?? 0} />
            )}
          </Card>
        )}

        {!hasFile && (
        <Card title="Tax computation">
          <Row label="Total income" value={r.totalIncome} />
          <Row
            label="Tax (slab + gains + cess, after rebate)"
            value={r.totalTax}
          />
          <Row label="Total TDS" value={tdsTotal} />
          {data.taxPaid > 0 && (
            <Row
              label="Advance / self-assessment tax paid (Schedule IT)"
              value={data.taxPaid}
            />
          )}
          <Row
            label={due >= 0 ? "Balance payable (self-assessment)" : "Refund"}
            value={Math.abs(due)}
          />
          {data.pastLosses.live.length > 0 && (
            <p className="mt-2 text-xs opacity-80">
              Schedule BFLA (earlier losses set off): short-term{" "}
              {inr(r.broughtForwardUsed.stcl)}, long-term{" "}
              {inr(r.broughtForwardUsed.ltcl)}, F&amp;O{" "}
              {inr(r.broughtForwardUsed.nonSpeculative)}, intraday{" "}
              {inr(r.broughtForwardUsed.speculative)}. In Schedule CFL, list
              each earlier year&apos;s loss with the year it came from (see{" "}
              <Link href="/app/losses" className="underline">
                Past losses
              </Link>
              ).
            </p>
          )}
          {(r.carryForward.capital > 0 ||
            r.carryForward.fno > 0 ||
            r.carryForward.intraday > 0) && (
            <p className="mt-2 text-xs text-amber-700">
              Carry forward loss (Schedule CFL): short-term capital{" "}
              {inr(r.carryForward.stcl)}, long-term capital{" "}
              {inr(r.carryForward.ltcl)}, F&amp;O {inr(r.carryForward.fno)},
              intraday {inr(r.carryForward.intraday)}. You get this only if you
              file by the due date.
            </p>
          )}
        </Card>
        )}
      </div>

      {rows112A.length > 0 && (
        <Card
          title={`Schedule 112A (${rows112A.length} shares)`}
          right={
            <button className={`${btnCls} print:hidden`} onClick={download112A}>
              CSV download
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Share</th>
                  <th>ISIN</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Sale value</th>
                  <th className="text-right">Cost</th>
                  <th className="text-right">Gain</th>
                </tr>
              </thead>
              <tbody>
                {rows112A.map((x) => (
                  <tr
                    key={x.isin || x.name}
                    className="border-t border-black/5 dark:border-white/10"
                  >
                    <td className="py-1">
                      {x.name}{" "}
                      {x.grandfathered && (
                        <span className="text-xs text-amber-700">
                          (before 2018)
                        </span>
                      )}
                    </td>
                    <td className="text-xs">
                      {x.isin || (x.grandfathered ? <span className="text-amber-700">Add ISIN</span> : "Not needed")}
                    </td>
                    <td className="text-right tabular-nums">{x.qty}</td>
                    <td className="text-right tabular-nums">
                      {inr(x.saleValue)}
                    </td>
                    <td className="text-right tabular-nums">{inr(x.cost)}</td>
                    <td className="text-right tabular-nums">{inr(x.gain)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs opacity-60">
            In Schedule 112A on the portal, match this file to the columns of
            &quot;Download CSV template&quot; and upload it. For shares marked
            &quot;before 2018&quot; you must fill in the 31 Jan 2018 price
            yourself (grandfathering).
          </p>
        </Card>
      )}

      {!hasFile && (
      <Card title="How to file (step by step)">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>
            <a
              href="https://www.incometax.gov.in"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              incometax.gov.in
            </a>
            : log in with your PAN.
          </li>
          <li>
            Open AIS and Form 26AS. Match salary, dividend, interest and share
            sales with the numbers here (the{" "}
            <Link href="/app/ais" className="underline">
              Check AIS
            </Link>{" "}
            page does this for you). If they differ, keep proof of the correct
            figure.
          </li>
          <li>
            e-File &gt; Income Tax Returns &gt; File Income Tax Return. Choose
            the year, &quot;Online&quot; mode, then <b>{choice.form}</b>.
          </li>
          <li>
            Check the pre-filled data, then enter the numbers from each schedule
            above.
          </li>
          {rows112A.length > 0 && <li>Upload the CSV in Schedule 112A.</li>}
          {due > 0 && (
            <li>
              Pay the balance tax of {inr(due)} through &quot;e-Pay Tax&quot;
              (Challan 280, self-assessment), then enter the challan details in
              the return.
            </li>
          )}
          <li>
            Submit and e-verify with Aadhaar OTP. This must be done within 30
            days, or the return is treated as not filed.
          </li>
        </ol>
        <p className="mt-2 text-xs opacity-60">
          This is a preparation aid, not tax advice. For large amounts, foreign
          income or assets, or F&amp;O losses, please confirm with a CA. You can
          change deductions on the <Link href="/app/tax">My tax</Link> page.
        </p>
      </Card>
      )}
    </div>
  );
}
