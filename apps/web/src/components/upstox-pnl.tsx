"use client";

import { isUpstoxPnlFile, pnlTotals, type PnlRow } from "@kuberflow/core";
import { useEffect, useState } from "react";
import { Card, ErrorNote } from "@/components/ui";
import { loadUpstoxPnl, type RecordFile } from "@/lib/tax-records";

const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const num = "px-2 text-right whitespace-nowrap";

/** Year-wise totals and trades from the Upstox tax P&L files. Shows nothing when there are none. */
export default function UpstoxPnl({ files }: { files: RecordFile[] }) {
  const [years, setYears] = useState<{ fy: string; rows: PnlRow[] }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadUpstoxPnl(files).then(
      (y) => live && setYears(y),
      (e) => live && setError((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, [files]);

  if (!files.some((f) => isUpstoxPnlFile(f.name))) return null;
  return (
    <Card title="Upstox tax P&L">
      <ErrorNote error={error} />
      {!years && !error && <p className="text-sm opacity-60">Loading…</p>}
      {years?.map(({ fy, rows }) => (
        <details key={fy} className="border-t border-black/5 py-2 text-sm dark:border-white/10">
          <summary className="cursor-pointer">
            <span className="font-medium">FY {fy}</span>{" "}
            <span className="opacity-80">
              {pnlTotals(rows)
                .map((t) => `${t.kind} ${inr(t.gain)}`)
                .join(" · ")}
            </span>
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left opacity-60">
                <tr>
                  <th className="py-1 pr-2">Scrip</th>
                  <th className="px-2">Type</th>
                  <th className="px-2">Bought</th>
                  <th className="px-2">Sold</th>
                  <th className={num}>Quantity</th>
                  <th className={num}>Buy amount</th>
                  <th className={num}>Sell amount</th>
                  <th className={num}>Gain or loss</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1 pr-2">{r.scrip}</td>
                    <td className="px-2 whitespace-nowrap">{r.kind}</td>
                    <td className="px-2 whitespace-nowrap">{r.buyDate || "—"}</td>
                    <td className="px-2 whitespace-nowrap">{r.sellDate || "—"}</td>
                    <td className={num}>{r.qty}</td>
                    <td className={num}>{inr(r.buyAmount)}</td>
                    <td className={num}>{inr(r.sellAmount)}</td>
                    <td className={num}>{inr(r.gain)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
      <p className="mt-2 text-xs opacity-70">From Upstox&apos;s own report, before charges. Open a year to see each trade.</p>
    </Card>
  );
}
