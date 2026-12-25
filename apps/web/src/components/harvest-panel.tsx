"use client";

import { checkLots, formatINR, harvest, mergeHoldings, toPaise, type LotCheck, type HarvestReport, type TaxInput } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, inputCls } from "@/components/ui";
import { db, today, userId } from "@/lib/db";
import { fetchCloses, fetchNavs } from "@/lib/nav";
import type { TaxData } from "@/lib/tax-data";

const inr = (n: number) => formatINR(toPaise(Math.round(n)));
const tone = (n: number) => (n >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-600");
const nice = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export interface Prices {
  values: Record<string, string>;
  /** Where an automatic price came from. */
  source: Map<string, string>;
  /** Which holdings have their full purchase history, compared with the latest statements. */
  check: LotCheck;
}

/** The newest statement of each account, without counting a holding twice. */
async function loadHeld() {
  const { data, error } = await db().from("statement_holdings").select("source,as_on,isin,name,kind,qty,value_paise").limit(5000);
  if (error && !/does not exist|schema cache/i.test(error.message)) throw new Error(error.message);
  return mergeHoldings(
    (data ?? []).map((r) => ({
      source: r.source as string,
      asOn: r.as_on as string,
      isin: (r.isin as string) ?? "",
      name: (r.name as string) ?? (r.isin as string),
      kind: r.kind as string,
      valuePaise: Number(r.value_paise),
      qty: Number(r.qty),
    })),
  ).held;
}

/** Saved prices, then NSE closes and AMFI NAVs over them. Null while loading. */
export function usePrices(data: TaxData | null) {
  const [prices, setPrices] = useState<Prices | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    let live = true;
    (async () => {
      const keys = [...new Set(data.lots.map((l) => l.symbol))];
      const [held, saved, navs, closes] = await Promise.all([
        loadHeld(),
        db().from("holding_prices").select("symbol,price"),
        fetchNavs(keys),
        fetchCloses(new Map(keys.map((k) => [k, data.names.get(k) ?? k]))),
      ]);
      if (saved.error) throw new Error(saved.error.message);
      if (!live) return;
      // A statement also carries a price, for example for a bond that has no NSE quote. Groww's API gives the buy price instead.
      const stated = Object.fromEntries(held.filter((h) => h.source !== "groww" && h.qty > 0 && h.valuePaise > 0).map((h) => [h.isin, String(Math.round(h.valuePaise / h.qty) / 100)]));
      setPrices({
        check: checkLots(
          data.lots,
          held.map((h) => ({ ...h, value: h.valuePaise / 100 })),
          data.isMf,
          (k) => data.names.get(k) ?? k,
        ),
        values: {
          ...stated,
          ...Object.fromEntries((saved.data ?? []).map((r) => [r.symbol as string, String(Number(r.price))])),
          ...Object.fromEntries(Object.entries(closes).map(([k, v]) => [k, String(v.close)])),
          ...Object.fromEntries(Object.entries(navs).map(([k, v]) => [k, String(v.nav)])),
        },
        source: new Map([...Object.keys(stated).map((k) => [k, "Statement"] as const), ...Object.keys(closes).map((k) => [k, "NSE close"] as const), ...Object.keys(navs).map((k) => [k, "NAV (AMFI)"] as const)]),
      });
    })().catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [data]);
  return { prices, setPrices, error };
}

/** `input` is the full-year estimate the ideas are measured against. */
export function useHarvest(data: TaxData | null, prices: Prices | null, input: TaxInput | null): HarvestReport | null {
  return useMemo(() => {
    if (!data || !prices || !input) return null;
    const p = Object.fromEntries(Object.entries(prices.values).map(([k, v]) => [k, Number(v)]));
    return harvest(prices.check.usable, p, today(), input, { kindOf: data.kindOf, isElss: data.isElss });
  }, [data, prices, input]);
}

export default function HarvestPanel({
  data,
  report,
  prices,
  setPrices,
}: {
  data: TaxData;
  report: HarvestReport;
  prices: Prices;
  setPrices: (p: Prices) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const name = (k: string) => data.names.get(k) ?? k;
  const symbols = [...new Set(prices.check.usable.map((l) => l.symbol))];
  const { incomplete } = prices.check;
  const units = (n: number) => String(Math.round(n * 1000) / 1000);
  const missing = symbols.filter((s) => !(Number(prices.values[s]) > 0));
  const saved = report.baseTax - report.taxAfterLosses;

  async function savePrice(symbol: string) {
    const price = Number(prices.values[symbol]);
    if (!(price > 0)) return;
    const { error } = await db()
      .from("holding_prices")
      .upsert({ user_id: await userId(), symbol, price, updated_at: new Date().toISOString() });
    if (error) setError(error.message);
  }

  if (!symbols.length && !incomplete.length)
    return (
      <Card title="Tax loss harvesting">
        <p className="text-sm">
          No holdings found. Please{" "}
          <Link href="/app/portfolio/import" className="underline">
            import your trades
          </Link>{" "}
          first.
        </p>
      </Card>
    );

  return (
    <>
      <ErrorNote error={error} />
      {incomplete.length > 0 && (
        <details className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          <summary className="cursor-pointer">
            <b>
              {incomplete.length} of your holdings {incomplete.length > 1 ? "are" : "is"} left out below
            </b>
            , because their full purchase history is not in KuberFloww. Without the oldest purchases a profit can look like a loss. Tap to see them.
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {incomplete.map((h) => (
              <li key={h.symbol}>
                {h.name}: {h.want > 0 ? `purchases found for ${units(h.have)} of ${units(h.want)} units` : `${units(h.have)} units in your trades, but not in your latest statement`}
              </li>
            ))}
          </ul>
          <p className="mt-2">
            Add older purchases with{" "}
            <Link href="/app/portfolio/mf-import" className="underline">
              Import mutual funds
            </Link>{" "}
            or{" "}
            <Link href="/app/portfolio/import" className="underline">
              Import trades
            </Link>
            .
          </p>
        </details>
      )}
      {missing.length > 0 && (
        <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          No price for {missing.length} holding{missing.length > 1 ? "s" : ""}: {missing.map(name).join(", ")}. They are left out below until you type a price under
          &quot;All holdings and prices&quot;.
        </p>
      )}

      <Card title="Book a loss to cut tax (tax loss harvesting)">
        {report.losses.length === 0 ? (
          <p className="text-sm">
            {report.otherLosses.length ? "Selling your holdings in loss would save little or no tax this year." : "None of your holdings with a price is in loss."}
          </p>
        ) : (
          <>
            <p className="mb-2 text-sm">
              Selling these before 31 March would lower this year&apos;s tax from {inr(report.baseTax)} to {inr(report.taxAfterLosses)}, a saving of <b>{inr(saved)}</b>.
              Each line assumes the ones above it are done.
            </p>
            <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
              {report.losses.map((l) => (
                <li key={l.symbol} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>
                    {name(l.symbol)}{" "}
                    <span className="text-xs opacity-60">
                      (sell the oldest {l.qty} units{l.longTerm < 0 && l.shortTerm >= 0 ? ", long term" : ""})
                    </span>
                  </span>
                  <span className="tabular-nums">
                    <span className="text-red-600">{inr(l.shortTerm + l.longTerm)}</span> · tax saved: <b>{inr(l.taxSaved)}</b>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {report.otherLosses.length > 0 && (
          <p className="mt-2 text-xs opacity-70">
            Also in loss, but with little or no saving this year: {report.otherLosses.map((l) => `${name(l.symbol)} (${inr(l.loss)})`).join(", ")}. A booked loss can be carried
            forward for 8 years if you file your ITR on time.
          </p>
        )}
      </Card>

      <Card title="Book long-term gains without tax">
        <p className="mb-2 text-sm">
          {inr(report.exemptionLeft)} of this year&apos;s ₹1.25 lakh tax-free limit on shares and Indian equity funds is left. It does not carry over to next year. Selling and
          buying back raises your purchase cost, so you pay less tax later.
        </p>
        {report.gains.length === 0 ? (
          <p className="text-sm opacity-70">No long-term gain worth booking fits without raising your tax or using up a loss.</p>
        ) : (
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {report.gains.map((g) => (
              <li key={g.symbol} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  {name(g.symbol)} <span className="text-xs opacity-60">(sell the oldest {g.qty} units)</span>
                </span>
                <span className="tabular-nums text-emerald-700 dark:text-emerald-400">{inr(g.gain)} gain, no extra tax</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs opacity-70">These gains still count towards the ₹12 lakh limit, so the list stops where your tax would start to rise.</p>
      </Card>

      {report.wait.length > 0 && (
        <Card title="Wait before selling these">
          <p className="mb-2 text-sm">These units are in profit and turn long term within 90 days, SIP by SIP. Long-term gains are taxed at a lower rate.</p>
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {report.wait.map((w) => (
              <li key={w.symbol} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  {name(w.symbol)} <span className="text-xs opacity-60">({w.qty} units)</span>
                </span>
                <span className="tabular-nums">
                  {inr(w.gain)} · from <b>{nice(w.from)}</b>{w.until !== w.from && <> to {nice(w.until)}</>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <details className="rounded-xl border border-black/10 p-4 dark:border-white/15" open={missing.length > 0}>
        <summary className="cursor-pointer font-semibold">All holdings and prices</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs opacity-60">
              <tr>
                <th className="py-1">Holding</th>
                <th>Price ₹</th>
                <th className="text-right">Short term</th>
                <th className="text-right">Long term</th>
              </tr>
            </thead>
            <tbody>
              {symbols.map((s) => {
                const h = report.holdings.find((x) => x.symbol === s);
                return (
                  <tr key={s} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1 pr-2">
                      {name(s)}
                      {h && !h.equity && <span className="block text-xs opacity-60">Gold, overseas fund or bond rules</span>}
                      {h && h.lockedQty > 0 && <span className="block text-xs opacity-60">{h.lockedQty} units locked (ELSS, 3 years)</span>}
                    </td>
                    <td>
                      {prices.source.has(s) ? (
                        <span className="tabular-nums">
                          {prices.values[s]} <span className="text-xs opacity-60">{prices.source.get(s)}</span>
                        </span>
                      ) : (
                        <input
                          aria-label={`Price of ${name(s)}`}
                          inputMode="decimal"
                          className={`${inputCls} w-28`}
                          value={prices.values[s] ?? ""}
                          onChange={(e) => setPrices({ ...prices, values: { ...prices.values, [s]: e.target.value.replace(/[^\d.]/g, "") } })}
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
      </details>
      <p className="text-xs opacity-60">
        To buy a holding back, wait until the next trading day: buying on the same day makes it an intraday trade. Exit load, brokerage, STT and DP charges are not
        included, and debt funds are not covered. A sale always takes the oldest units in that demat account or folio first. This is a calculation, not
        SEBI-registered advice.
      </p>
    </>
  );
}
