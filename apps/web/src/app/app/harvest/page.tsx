"use client";

import { compareRegimes, harvest, type HarvestReport } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, inputCls } from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import { fetchCloses, fetchNavs } from "@/lib/nav";
import { loadTaxData, type TaxData } from "@/lib/tax-data";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const tone = (n: number) => (n >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-600");

export default function HarvestPage() {
  const [data, setData] = useState<TaxData | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [auto, setAuto] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const fy = fyOf(today());

  const load = useCallback(async () => {
    const [d, p] = await Promise.all([loadTaxData(fy, true), db().from("holding_prices").select("symbol,price")]);
    if (p.error) throw new Error(p.error.message);
    // Mutual funds get the latest NAV from AMFI, shares the last NSE closing price. Anything missing can be typed.
    const [navs, closes] = await Promise.all([
      fetchNavs(d.lots.map((l) => l.symbol)),
      fetchCloses(new Map(d.lots.map((l) => [l.symbol, d.names.get(l.symbol) ?? l.symbol]))),
    ]);
    setAuto(
      new Map([
        ...Object.keys(closes).map((k) => [k, "NSE close"] as const),
        ...Object.keys(navs).map((k) => [k, "NAV (AMFI)"] as const),
      ]),
    );
    setPrices({
      ...Object.fromEntries((p.data ?? []).map((r) => [r.symbol, String(Number(r.price))])),
      ...Object.fromEntries(Object.entries(closes).map(([k, v]) => [k, String(v.close)])),
      ...Object.fromEntries(Object.entries(navs).map(([k, v]) => [k, String(v.nav)])),
    });
    setData(d);
  }, [fy]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    load().catch((e) => setError((e as Error).message));
  }, [load]);

  async function savePrice(symbol: string) {
    const price = Number(prices[symbol]);
    if (!(price > 0)) return;
    const { error } = await db()
      .from("holding_prices")
      .upsert({ user_id: await userId(), symbol, price, updated_at: new Date().toISOString() });
    if (error) setError(error.message);
  }

  const report: (HarvestReport & { regime: "new" | "old" }) | null = useMemo(() => {
    if (!data) return null;
    const regime = compareRegimes(data.input).better;
    const p = Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, Number(v)]));
    return { ...harvest(data.lots, p, today(), data.input, regime), regime };
  }, [data, prices]);

  if (error) return <ErrorNote error={error} />;
  if (!data || !report) return <p className="text-sm opacity-60">Loading...</p>;
  const name = (k: string) => data.names.get(k) ?? k;
  const symbols = [...new Set(data.lots.map((l) => l.symbol))];
  const lossSaved = report.losses.reduce((n, l) => n + l.taxSaved, 0);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Save tax (FY {fy})</h1>
      <p className="text-sm opacity-70">
        Share prices are filled in from the last NSE closing price and mutual fund NAVs from AMFI. Type a price only where it is missing. You will then see how selling a share would change this year’s tax.
        This is only a calculation, not advice to buy or sell. A demat sale always sells your oldest shares first (FIFO), and these numbers
        follow the same rule.
      </p>

      {symbols.length === 0 ? (
        <Card>
          <p className="text-sm">
            No holdings found. Please{" "}
            <Link href="/app/portfolio/import" className="underline">
              import your trades
            </Link>{" "}
            first.
          </p>
        </Card>
      ) : (
        <Card title="Today's price">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Share</th>
                  <th>Today’s price ₹</th>
                  <th className="text-right">Short term</th>
                  <th className="text-right">Long term</th>
                </tr>
              </thead>
              <tbody>
                {symbols.map((s) => {
                  const h = report.holdings.find((x) => x.symbol === s);
                  return (
                    <tr key={s} className="border-t border-black/5 dark:border-white/10">
                      <td className="py-1">{name(s)}</td>
                      <td>
                        {auto.has(s) ? (
                          <span className="tabular-nums">
                            ₹{prices[s]} <span className="text-xs opacity-60">{auto.get(s)}</span>
                          </span>
                        ) : (
                        <input
                          inputMode="decimal"
                          className={`${inputCls} w-28`}
                          value={prices[s] ?? ""}
                          onChange={(e) => setPrices({ ...prices, [s]: e.target.value.replace(/[^\d.]/g, "") })}
                          onBlur={() => savePrice(s)}
                        />
                        )}
                      </td>
                      <td className={`text-right tabular-nums ${h ? tone(h.shortTerm) : ""}`}>{h ? inr(h.shortTerm) : "-"}</td>
                      <td className={`text-right tabular-nums ${h ? tone(h.longTerm) : ""}`}>{h ? inr(h.longTerm) : "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title="1. Loss booking (tax loss harvesting)">
        {report.losses.length === 0 ? (
          <p className="text-sm opacity-60">Once you enter prices, shares in loss will show here.</p>
        ) : (
          <>
            <p className="mb-2 text-sm">
              This year’s gains (STCG {inr(data.input.stcgEquity ?? 0)}, LTCG {inr(data.input.ltcgEquity ?? 0)}) can be reduced by booking losses.
              A short-term loss can offset both, a long-term loss only LTCG. Booking all of them could cut your tax by about{" "}
              <b>{inr(lossSaved)}</b> (each share is worked out separately).
            </p>
            <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
              {report.losses.map((l) => (
                <li key={l.symbol} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>
                    {name(l.symbol)} <span className="text-xs opacity-60">({l.qty} shares)</span>
                  </span>
                  <span className="tabular-nums">
                    <span className="text-red-600">{inr(l.loss)}</span> · tax saved: <b>{inr(l.taxSaved)}</b>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs opacity-60">
              If tax saved shows ₹0, there are no gains this year for the loss to offset. The loss can still be carried forward for 8 years
              (only if you file your ITR on time).
            </p>
          </>
        )}
      </Card>

      <Card title="2. Use the ₹1.25 lakh LTCG exemption (gain harvesting)">
        <p className="mb-2 text-sm">
          You can book up to {inr(report.exemptionLeft)} of long-term gains this year without tax. Selling and buying back raises your
          purchase cost, so you pay less tax later.
        </p>
        {report.gains.length === 0 ? (
          <p className="text-sm opacity-60">Once you enter prices, shares held over 12 months with gains will show here.</p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {report.gains.map((g) => (
              <li key={g.symbol} className="flex justify-between gap-2 py-1.5">
                <span>
                  {name(g.symbol)}: <b>{g.qty}</b> shares
                </span>
                <span className="tabular-nums text-emerald-700 dark:text-emerald-400">{inr(g.gain)} gain, tax ₹0</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs opacity-60">
        Worked out on the {report.regime === "new" ? "new" : "old"} regime (the cheaper one for you). Brokerage, STT and DP charges are
        not included. This is not SEBI-registered advice.
      </p>
    </div>
  );
}
