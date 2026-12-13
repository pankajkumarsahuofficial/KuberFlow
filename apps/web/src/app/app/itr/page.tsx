"use client";

import { ITR_QUARTERS, RULES, byQuarter, chooseItr, compareRegimes, schedule112A, schedule112ACsv } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, ErrorNote, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { fyOf, today } from "@/lib/db";
import { loadTaxData, type TaxData } from "@/lib/tax-data";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

function Row({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return (
    <div className="flex justify-between gap-3 border-t border-black/5 py-1.5 text-sm first:border-0 dark:border-white/10">
      <span>
        {label} {note && <span className="block text-xs opacity-60">{note}</span>}
      </span>
      <span className="tabular-nums">{typeof value === "number" ? inr(value) : value}</span>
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
  // From April to the filing deadline people file for last year, so that is the default.
  const [fy, setFy] = useState(today().slice(5) <= "09-30" ? lastFy : thisFy);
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
  if (!data) return <p className="text-sm opacity-60">Load ho raha hai...</p>;

  const startYear = Number(fy.slice(0, 4));
  const i = data.input;
  const result = compareRegimes(i);
  const regime = result.better;
  const r = result[regime];
  const choice = chooseItr(
    {
      totalIncome: r.totalIncome,
      stcg: i.stcgEquity ?? 0,
      ltcg: i.ltcgEquity ?? 0,
      intraday: i.intradayIncome ?? 0,
      fno: i.fnoIncome ?? 0,
      hasBusinessTrades: data.hasBusinessTrades,
      hasCarryForward: r.carryForward.capital > 0 || r.carryForward.fno > 0 || r.carryForward.intraday > 0,
    },
    startYear,
  );
  const rows112A = schedule112A(data.realised, data.names);
  const stcgQ = byQuarter(data.realised.filter((g) => g.bucket === "STCG"), (g) => g.sellDate, (g) => g.gain);
  const ltcgQ = byQuarter(data.realised.filter((g) => g.bucket === "LTCG"), (g) => g.sellDate, (g) => g.gain);
  const divQ = byQuarter(data.dividendRows, (d) => d.pay_date, (d) => d.gross);
  const divTds = data.dividendRows.reduce((n, d) => n + d.tds, 0);
  const std = RULES[regime].standardDeduction;
  const d = i.deductions ?? {};
  const tdsTotal = data.tdsPaid + divTds;
  const due = r.totalTax - tdsTotal;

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
          <select className={`${inputCls} w-32`} value={fy} onChange={(e) => setFy(e.target.value)}>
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
      <h1 className="hidden text-xl font-semibold print:block">Kuberflow ITR summary, FY {fy}</h1>

      <p className="rounded-lg bg-black/5 p-3 text-sm dark:bg-white/10 print:hidden">
        Kuberflow aapki ITR ki taiyari karta hai: kaunsa form, har schedule me kya bharna hai, aur 112A ki CSV. Return file aap khud{" "}
        <a href="https://www.incometax.gov.in" target="_blank" rel="noreferrer" className="underline">
          incometax.gov.in
        </a>{" "}
        par karte ho. Seedha app se file karne ke liye Income Tax Department ki ERI registration chahiye, jo abhi nahi hai.
      </p>

      {data.unmatched > 0 && (
        <p className="rounded-lg bg-amber-100 p-2 text-sm text-amber-900 print:hidden">
          {data.unmatched} sell trades ka buy nahi mila. Pichhle saalon ki tradebook bhi import karein, warna capital gains galat honge.
        </p>
      )}

      <Card>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <p className="text-xs opacity-60">Aapka form</p>
            <p className="text-2xl font-semibold">{choice.form}</p>
          </div>
          <div>
            <p className="text-xs opacity-60">Regime</p>
            <p className="text-lg font-semibold">{regime === "new" ? "New (default)" : "Old"}</p>
            <p className="text-xs opacity-60">doosre se {inr(result.saving)} kam</p>
          </div>
          <div>
            <p className="text-xs opacity-60">Aakhri tareekh</p>
            <p className="text-lg font-semibold">{choice.dueDate}</p>
          </div>
          <div>
            <p className="text-xs opacity-60">{due >= 0 ? "Bharna baaki" : "Refund"}</p>
            <p className={`text-lg font-semibold tabular-nums ${due > 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400"}`}>{inr(Math.abs(due))}</p>
          </div>
        </div>
        <p className="mt-2 text-sm opacity-80">{choice.why}</p>
        {regime === "old" && choice.form === "ITR-3" && (
          <p className="mt-1 text-xs text-amber-700">ITR-3 me old regime ke liye due date se pehle Form 10-IEA bharna hota hai.</p>
        )}
        {data.fnoTurnover > 100_000_000 && (
          <p className="mt-1 text-xs text-amber-700">F&amp;O turnover ₹10 crore se zyada hai, tax audit lag sakta hai. CA se baat karein.</p>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Schedule S: Salary">
          <Row label="Gross salary (payslips se)" value={i.salary} note={`${data.months} payslip mile${data.months < 12 ? ". Form 16 se milaan karein." : ""}`} />
          <Row label="Standard deduction" value={-std} />
          {regime === "old" && <Row label="Professional tax" value={-(d.professionalTax ?? 0)} />}
          {regime === "old" && (d.hraExemption ?? 0) > 0 && <Row label="HRA exemption (sec 10)" value={-(d.hraExemption ?? 0)} />}
          <Row label="TDS salary par (Form 16)" value={data.tdsPaid} />
        </Card>

        <Card title="Schedule OS: Other sources">
          <Row label="Dividend" value={data.dividends} />
          <Row label="Interest" value={data.interest} />
          <Row label="TDS dividend par" value={divTds} />
          {data.dividends > 0 && (
            <>
              <p className="mt-2 text-xs opacity-60">Dividend quarter-wise (form me alag maanga jaata hai):</p>
              <Quarters values={divQ} />
            </>
          )}
        </Card>

        {(i.stcgEquity || i.ltcgEquity) ? (
          <Card title="Schedule CG: Capital gains (shares)">
            <Row label="STCG sec 111A (20%)" value={i.stcgEquity ?? 0} />
            <Quarters values={stcgQ} />
            <div className="mt-3" />
            <Row label="LTCG sec 112A (12.5%, ₹1.25L chhoot)" value={i.ltcgEquity ?? 0} />
            <Quarters values={ltcgQ} />
            <p className="mt-2 text-xs opacity-60">Sale value aur cost ki poori list broker ki capital gains report me bhi hoti hai, usse milaan karein.</p>
          </Card>
        ) : null}

        {choice.form === "ITR-3" && (
          <Card title="Schedule BP: Trading (business)">
            <Row label="F&O net profit/loss (non-speculative)" value={i.fnoIncome ?? 0} />
            <Row label="F&O turnover" value={data.fnoTurnover} note="Har trade ke profit/loss ka absolute total" />
            <Row label="Intraday net (speculative)" value={i.intradayIncome ?? 0} />
            <p className="mt-2 text-xs opacity-60">
              No-account case me &quot;Profit and Loss&quot; aur &quot;Trading Account&quot; me ye numbers jaate hain. Brokerage aur STT expense
              ke roop me ghata sakte ho (broker ki P&amp;L report se).
            </p>
          </Card>
        )}

        {regime === "old" && (
          <Card title="Schedule VI-A: Deductions">
            <Row label="80C" value={Math.min(d.sec80C ?? 0, 150_000)} />
            <Row label="80D" value={d.sec80D ?? 0} />
            <Row label="80CCD(1B)" value={Math.min(d.sec80CCD1B ?? 0, 50_000)} />
            <Row label="Home loan interest (24b)" value={Math.min(d.homeLoanInterest ?? 0, 200_000)} />
          </Card>
        )}

        <Card title="Tax ka hisaab">
          <Row label="Total income" value={r.totalIncome} />
          <Row label="Tax (slab + gains + cess, rebate ke baad)" value={r.totalTax} />
          <Row label="TDS kul" value={tdsTotal} />
          <Row label={due >= 0 ? "Bharna baaki (self-assessment)" : "Refund"} value={Math.abs(due)} />
          {(r.carryForward.capital > 0 || r.carryForward.fno > 0 || r.carryForward.intraday > 0) && (
            <p className="mt-2 text-xs text-amber-700">
              Carry forward loss (Schedule CFL): capital {inr(r.carryForward.capital)}, F&amp;O {inr(r.carryForward.fno)}, intraday{" "}
              {inr(r.carryForward.intraday)}. Ye sirf due date tak file karne par milta hai.
            </p>
          )}
        </Card>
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
                  <tr key={x.isin || x.name} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1">
                      {x.name} {x.grandfathered && <span className="text-xs text-amber-700">(2018 se pehle)</span>}
                    </td>
                    <td className="text-xs">{x.isin || <span className="text-amber-700">ISIN daalein</span>}</td>
                    <td className="text-right tabular-nums">{x.qty}</td>
                    <td className="text-right tabular-nums">{inr(x.saleValue)}</td>
                    <td className="text-right tabular-nums">{inr(x.cost)}</td>
                    <td className="text-right tabular-nums">{inr(x.gain)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs opacity-60">
            Portal par Schedule 112A me &quot;Download CSV template&quot; ke columns se is file ko milaa kar upload karein. &quot;2018 se pehle&quot; wale
            shares me 31 Jan 2018 ka bhav khud bharna hoga (grandfathering).
          </p>
        </Card>
      )}

      <Card title="File kaise karein (step by step)">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>
            <a href="https://www.incometax.gov.in" target="_blank" rel="noreferrer" className="underline">
              incometax.gov.in
            </a>{" "}
            par PAN se login karein.
          </li>
          <li>AIS aur Form 26AS kholein. Salary, dividend, interest aur share sales yahan ke numbers se milayein. Farak ho to sahi number ka proof rakhein.</li>
          <li>
            e-File &gt; Income Tax Returns &gt; File Income Tax Return. Saal chunein, &quot;Online&quot; mode, phir <b>{choice.form}</b> chunein.
          </li>
          <li>Pre-filled data check karein, phir upar ke har schedule ke numbers bharein.</li>
          {rows112A.length > 0 && <li>Schedule 112A me CSV upload karein.</li>}
          {due > 0 && <li>Bacha hua tax {inr(due)} &quot;e-Pay Tax&quot; se bharein (Challan 280, self-assessment), phir challan ki detail return me daalein.</li>}
          <li>Submit karke Aadhaar OTP se e-verify karein. Ye 30 din ke andar zaroori hai, warna return maana nahi jaata.</li>
        </ol>
        <p className="mt-2 text-xs opacity-60">
          Ye taiyari ke liye hisaab hai, tax advice nahi. Bade amount, foreign income/assets, ya F&amp;O me nuksaan ho to CA se ek baar confirm
          karein. <Link href="/app/tax">Mera tax</Link> page par deductions badal sakte ho.
        </p>
      </Card>
    </div>
  );
}
