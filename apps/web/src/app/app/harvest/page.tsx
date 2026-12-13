"use client";

import { compareRegimes, harvest, type HarvestReport } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, inputCls } from "@/components/ui";
import { db, fyOf, today, userId } from "@/lib/db";
import { loadTaxData, type TaxData } from "@/lib/tax-data";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const tone = (n: number) => (n >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-600");

export default function HarvestPage() {
  const [data, setData] = useState<TaxData | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const fy = fyOf(today());

  const load = useCallback(async () => {
    const [d, p] = await Promise.all([loadTaxData(fy, true), db().from("holding_prices").select("symbol,price")]);
    if (p.error) throw new Error(p.error.message);
    setPrices(Object.fromEntries((p.data ?? []).map((r) => [r.symbol, String(Number(r.price))])));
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
  if (!data || !report) return <p className="text-sm opacity-60">Load ho raha hai...</p>;
  const name = (k: string) => data.names.get(k) ?? k;
  const symbols = [...new Set(data.lots.map((l) => l.symbol))];
  const lossSaved = report.losses.reduce((n, l) => n + l.taxSaved, 0);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Tax bachayein (FY {fy})</h1>
      <p className="text-sm opacity-70">
        Har share ka aaj ka bhav daalein (broker app me dekh kar). Phir dikhega ki kisi share ko bechne se is saal ka tax kitna badlega. Ye
        sirf hisaab hai, kharidne ya bechne ki salah nahi. Demat me bechne par sabse purane shares pehle bikte hain (FIFO), hisaab usi tarah
        hai.
      </p>

      {symbols.length === 0 ? (
        <Card>
          <p className="text-sm">
            Koi holding nahi mili. Pehle{" "}
            <Link href="/app/portfolio/import" className="underline">
              trades import karein
            </Link>
            .
          </p>
        </Card>
      ) : (
        <Card title="Aaj ka bhav">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Share</th>
                  <th>Aaj ka bhav ₹</th>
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
                        <input
                          inputMode="decimal"
                          className={`${inputCls} w-28`}
                          value={prices[s] ?? ""}
                          onChange={(e) => setPrices({ ...prices, [s]: e.target.value.replace(/[^\d.]/g, "") })}
                          onBlur={() => savePrice(s)}
                        />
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
          <p className="text-sm opacity-60">Bhav daalne ke baad, jin shares me nuksaan hai wo yahan dikhenge.</p>
        ) : (
          <>
            <p className="mb-2 text-sm">
              Is saal ka munafa (STCG {inr(data.input.stcgEquity ?? 0)}, LTCG {inr(data.input.ltcgEquity ?? 0)}) loss se kam ho sakta hai.
              Short term loss dono se katta hai, long term loss sirf LTCG se. Sab loss book karne par lagbhag{" "}
              <b>{inr(lossSaved)}</b> tak tax kam ho sakta hai (har share alag se gina gaya hai).
            </p>
            <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
              {report.losses.map((l) => (
                <li key={l.symbol} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>
                    {name(l.symbol)} <span className="text-xs opacity-60">({l.qty} shares)</span>
                  </span>
                  <span className="tabular-nums">
                    <span className="text-red-600">{inr(l.loss)}</span> · tax kam: <b>{inr(l.taxSaved)}</b>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs opacity-60">
              Tax kam ₹0 dikhe to is saal koi munafa nahi hai jisse loss kate. Loss phir bhi 8 saal tak carry forward ho sakta hai (ITR time par
              file karna zaroori).
            </p>
          </>
        )}
      </Card>

      <Card title="2. LTCG ₹1.25 lakh chhoot ka faayda (gain harvesting)">
        <p className="mb-2 text-sm">
          Is saal {inr(report.exemptionLeft)} tak long term munafa bina tax ke book ho sakta hai. Bech kar wapas kharidne se aapki kharid
          keemat upar ho jaati hai, aur aage tax kam lagta hai.
        </p>
        {report.gains.length === 0 ? (
          <p className="text-sm opacity-60">Bhav daalne ke baad, 12 mahine se purane munafe wale shares yahan dikhenge.</p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {report.gains.map((g) => (
              <li key={g.symbol} className="flex justify-between gap-2 py-1.5">
                <span>
                  {name(g.symbol)}: <b>{g.qty}</b> shares
                </span>
                <span className="tabular-nums text-emerald-700 dark:text-emerald-400">{inr(g.gain)} munafa, tax ₹0</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs opacity-60">
        Hisaab {report.regime === "new" ? "new" : "old"} regime par (aapke liye jo sasta hai). Brokerage, STT aur DP charges shaamil nahi. Ye SEBI
        registered advice nahi hai.
      </p>
    </div>
  );
}
