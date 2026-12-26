"use client";

import {
  assetMix,
  assetValue,
  atMarketPrice,
  classOfAsset,
  classOfHolding,
  formatINR,
  mergeHoldings,
  type AssetClass,
  type AssetLike,
} from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import { db, today } from "@/lib/db";

/** Fixed colour per class (the colour follows the class, never its rank). Light / dark steps. */
const COLOR: Record<AssetClass, string> = {
  stocks: "bg-[#257de0] dark:bg-[#338ced]",
  equity_mf: "bg-[#f47230] dark:bg-[#e76624]",
  debt_mf: "bg-[#00b894] dark:bg-[#00a888]",
  gold_silver: "bg-[#f2a600] dark:bg-[#d28e05]",
  bonds: "bg-[#ee7fac] dark:bg-[#e24d8b]",
  fixed_income: "bg-[#008a17] dark:bg-[#0aac23]",
  retirement: "bg-[#6a4ce2] dark:bg-[#9887ef]",
  real_estate: "bg-[#ec4647] dark:bg-[#eb6263]",
  hybrid_mf: "bg-[#8a8a8a] dark:bg-[#9c9c9c]",
  other: "bg-[#c4c4c4] dark:bg-[#6b6b6b]",
};

export interface TradeHolding {
  name: string;
  isin: string;
  isMf: boolean;
  valuePaise: number;
}

/**
 * Splits everything you own into stocks, mutual funds (equity / hybrid / debt), gold and silver,
 * bonds, FD and small savings, PPF/EPF/NPS and real estate.
 * Broker and depository statements are merged so the same shares are counted once.
 */
export default function AssetMixCard({
  fromTrades,
}: {
  fromTrades: TradeHolding[];
}) {
  const [rows, setRows] = useState<
    { cls: AssetClass; name: string; valuePaise: number }[] | null
  >(null);
  const [open, setOpen] = useState<AssetClass | null>(null);
  const [basis, setBasis] = useState("");

  useEffect(() => {
    void (async () => {
      const [st, as] = await Promise.all([
        db()
          .from("statement_holdings")
          .select("source,as_on,isin,name,kind,qty,value_paise")
          .limit(5000),
        db()
          .from("assets")
          .select(
            "kind,name,invested_paise,current_value_paise,rate,start_date,maturity_date,units,unit_price_paise",
          )
          .eq("closed", false),
      ]);
      const hold = (st.data ?? []).map((r) => ({
        source: r.source,
        asOn: r.as_on,
        isin: r.isin ?? "",
        name: r.name ?? r.isin,
        kind: r.kind as string,
        qty: Number(r.qty),
        valuePaise: Number(r.value_paise),
      }));
      const { held: merged, leftOut } = mergeHoldings(atMarketPrice(hold));
      const out = merged.map((h) => ({
        cls: classOfHolding(h.name, h.kind, h.isin),
        name: h.name,
        valuePaise: h.valuePaise,
      }));
      if (!merged.length) {
        for (const t of fromTrades)
          out.push({
            cls: classOfHolding(t.name, t.isMf ? "MF" : "EQ", t.isin),
            name: t.name,
            valuePaise: t.valuePaise,
          });
        setBasis(
          fromTrades.length
            ? "Shares and funds are worked out from your trades."
            : "",
        );
      } else {
        const dates = [...new Set(merged.map((h) => h.asOn))].sort();
        setBasis(
          `Shares and funds from your latest statements (${dates[0]}${dates.length > 1 ? ` to ${dates.at(-1)}` : ""}), counted once even if two statements list them.${
            leftOut.length
              ? ` Left out, because newer files no longer list them: ${leftOut.map((h) => `${h.name} (${formatINR(h.valuePaise)})`).join(", ")}.`
              : ""
          }`,
        );
      }
      for (const a of as.data ?? []) {
        out.push({
          cls: classOfAsset(a.kind),
          name: a.name,
          valuePaise: assetValue(a as AssetLike, today()).value,
        });
      }
      setRows(out);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trade holdings are only a fallback; load once
  }, [fromTrades.length]);

  if (!rows) return null;
  const mix = assetMix(rows);
  const total = mix.reduce((s, l) => s + l.valuePaise, 0);
  if (!total) return null;

  return (
    <Card title={`Asset mix · ${formatINR(total)}`}>
      <div className="flex flex-col gap-3 text-sm">
        <div
          className="flex h-4 w-full gap-[2px] overflow-hidden rounded"
          role="img"
          aria-label="Asset mix bar"
        >
          {mix.map((l) => (
            <div
              key={l.cls}
              className={`${COLOR[l.cls]} h-full first:rounded-l last:rounded-r`}
              style={{ width: `${l.share * 100}%` }}
              title={`${l.label}: ${formatINR(l.valuePaise)} (${(l.share * 100).toFixed(1)}%)`}
            />
          ))}
        </div>
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {mix.map((l) => (
            <li key={l.cls} className="py-1.5">
              <button
                className="flex w-full items-center justify-between gap-2 text-left"
                onClick={() => setOpen(open === l.cls ? null : l.cls)}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`inline-block h-2.5 w-2.5 rounded-sm ${COLOR[l.cls]}`}
                    aria-hidden
                  />
                  {l.label}
                  <span className="opacity-70">({l.items.length})</span>
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums">
                  {formatINR(l.valuePaise)}{" "}
                  <span className="inline-block w-14 text-right opacity-60">
                    {(l.share * 100).toFixed(1)}%
                  </span>
                </span>
              </button>
              {open === l.cls && (
                <ul className="mt-1 ml-5 text-xs opacity-80">
                  {l.items.map((it, i) => (
                    <li key={i} className="flex justify-between py-0.5">
                      <span className="truncate pr-2">{it.name}</span>
                      <span className="tabular-nums">
                        {formatINR(it.valuePaise)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs opacity-60">
          {basis} FD, PPF, gold and property come from{" "}
          <Link href="/app/assets" className="underline">
            Other investments
          </Link>
          . Tap a row to see what is in it.
        </p>
      </div>
    </Card>
  );
}
