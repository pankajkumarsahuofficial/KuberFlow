"use client";

import { compareRegimes, type TaxResult } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, ErrorNote } from "@/components/ui";
import { fyOf, listTrades, today } from "@/lib/db";
import { loadTaxData, type TaxData } from "@/lib/tax-data";

const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
const tone = (n: number) => (n > 0 ? "text-emerald-700 dark:text-emerald-400" : n < 0 ? "text-red-600" : "opacity-60");
/** Tax rules in the app are those from FY 2025-26 on; older years had other rates, so only gains are shown. */
const FIRST_TAX_YEAR = "2025-26";

interface Year {
  fy: string;
  d: TaxData;
  best: TaxResult;
  regime: "new" | "old";
}

export default function TaxYearsPage() {
  const [years, setYears] = useState<Year[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const trades = await listTrades();
      const fys = [...new Set(trades.map((t) => fyOf(t.trade_date)).concat(fyOf(today())))].sort();
      const out: Year[] = [];
      for (const fy of fys) {
        const d = await loadTaxData(fy, fy === fyOf(today()));
        const c = compareRegimes(d.input);
        out.push({ fy, d, best: c[c.better], regime: c.better });
      }
      setYears(out.reverse());
    })().catch((e) => setError((e as Error).message));
  }, []);

  const current = years?.find((y) => y.fy === fyOf(today()));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Tax by year</h1>
        <p className="text-sm opacity-70">
          All your trades grouped by financial year (April to March), with the gains, losses and likely tax for each year. Open a year in{" "}
          <Link href="/app/tax" className="underline">
            My tax
          </Link>{" "}
          for full details.
        </p>
      </div>
      <ErrorNote error={error} />
      {!years && !error && <p className="text-sm opacity-60">Working it out…</p>}

      {years && (
        <Card title="Year by year">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Year</th>
                  <th className="text-right">Intraday</th>
                  <th className="text-right">Short-term (STCG)</th>
                  <th className="text-right">Long-term (LTCG)</th>
                  <th className="text-right">F&amp;O</th>
                  <th className="text-right">Likely tax</th>
                  <th className="text-right">Loss to carry forward</th>
                </tr>
              </thead>
              <tbody>
                {years.map(({ fy, d, best, regime }) => {
                  const cf = best.carryForward;
                  const carry = cf.intraday + cf.fno + cf.stcl + cf.ltcl;
                  const showTax = fy >= FIRST_TAX_YEAR;
                  return (
                    <tr key={fy} className="border-t border-black/5 align-top dark:border-white/10">
                      <td className="py-2 font-medium">
                        {fy}
                        {fy === fyOf(today()) && <span className="ml-1 text-xs opacity-60">(this year)</span>}
                        {d.unmatched > 0 && <div className="text-xs text-amber-700 dark:text-amber-400">{d.unmatched} sale(s) without a buy</div>}
                      </td>
                      {[d.input.intradayIncome ?? 0, (d.input.stcgEquity ?? 0) + (d.input.stcgOther ?? 0), (d.input.ltcgEquity ?? 0) + (d.input.ltcgOther ?? 0), d.input.fnoIncome ?? 0].map((v, i) => (
                        <td key={i} className={`text-right ${tone(v)}`}>
                          {inr(v)}
                        </td>
                      ))}
                      <td className="text-right">
                        {showTax ? (
                          <>
                            {inr(best.totalTax)}
                            <div className="text-xs opacity-60">{regime} regime{d.salarySource === "none" ? ", no salary entered" : ""}</div>
                          </>
                        ) : (
                          <span className="text-xs opacity-60">older rates, see note</span>
                        )}
                      </td>
                      <td className="text-right">
                        {carry > 0 ? (
                          <>
                            {inr(carry)}
                            <div className="text-xs opacity-60">
                              {[
                                cf.intraday && `intraday ${inr(cf.intraday)}`,
                                cf.fno && `F&O ${inr(cf.fno)}`,
                                cf.stcl && `STCL ${inr(cf.stcl)}`,
                                cf.ltcl && `LTCL ${inr(cf.ltcl)}`,
                              ]
                                .filter(Boolean)
                                .join(", ")}
                            </div>
                          </>
                        ) : (
                          <span className="opacity-60">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="mt-3 list-disc pl-5 text-xs opacity-70">
            <li>Gains are after brokerage and other charges. Shares are matched first-in, first-out, as the tax rules require.</li>
            <li>
              Likely tax includes salary, interest and dividends you entered for that year, and picks the cheaper regime. It is shown from FY {FIRST_TAX_YEAR} on;
              earlier years had different rates (for example STCG 15% and LTCG 10% before 23 July 2024), so only gains are shown for them.
            </li>
            <li>
              A loss can be carried forward only if that year&apos;s ITR was filed by the due date. If you did, add it on{" "}
              <Link href="/app/losses" className="underline">
                Past losses
              </Link>{" "}
              so later years use it.
            </li>
            <li>&quot;Sale without a buy&quot; means the buy is older than your imported trades. Import an older tradebook so the gain is right.</li>
          </ul>
        </Card>
      )}

      {current && (
        <Card title={`Save tax this year (${current.fy})`}>
          <p className="text-sm">
            So far this year: short-term {inr((current.d.input.stcgEquity ?? 0) + (current.d.input.stcgOther ?? 0))}, long-term{" "}
            {inr((current.d.input.ltcgEquity ?? 0) + (current.d.input.ltcgOther ?? 0))}. Long-term gains on shares and
            equity funds are tax-free up to ₹1.25 lakh a year.
          </p>
          <ol className="mt-2 list-decimal pl-5 text-sm">
            <li>
              <b>Book losses (tax-loss harvesting):</b> if you hold shares or funds that are below your buy price, selling them before 31 March books a loss that
              cuts this year&apos;s gains. A short-term loss can reduce both short- and long-term gains; a long-term loss only long-term gains.
            </li>
            <li>
              <b>Book tax-free long-term gains:</b> if your long-term gain this year is under ₹1.25 lakh, you can sell profitable shares held over a year and buy
              them back, to raise your buy price at no tax.
            </li>
            <li>
              <b>Buy back carefully:</b> Indian law has no wash-sale rule, but sell and buy on different days (not intraday), or the pair counts as a speculative
              intraday trade.
            </li>
            <li>Remember brokerage, STT and exit loads; skip a step if the charges are more than the tax saved.</li>
          </ol>
          <Link href="/app/tax-plan#harvest" className="mt-3 inline-block text-sm font-medium underline">
            See the exact shares and amounts on Tax plan →
          </Link>
        </Card>
      )}
    </div>
  );
}
