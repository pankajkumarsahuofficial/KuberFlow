"use client";

import { parseCsv, parseTradebook, type Broker, type TradeRow } from "@kuberflow/core";
import Link from "next/link";
import { useState } from "react";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { db, listTrades, userId } from "@/lib/db";

type Row = TradeRow & { duplicate: boolean };

/** Turns an .xlsx or .csv file into a table of text cells. Runs in the browser only. */
async function readTable(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import("read-excel-file/browser");
    const data = (await readSheet(file)) as unknown[][];
    return data.map((r) =>
      r.map((c) => {
        if (c instanceof Date) return c.toISOString().slice(0, 10);
        return c === null || c === undefined ? "" : String(c).trim();
      }),
    );
  }
  return parseCsv(await file.text());
}

export default function TradeImportPage() {
  const [broker, setBroker] = useState<Broker>("upstox");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File) {
    setError(null);
    setDone(null);
    setRows([]);
    setFileName(file.name);
    try {
      const parsed = parseTradebook(await readTable(file), file.name);
      if (!parsed.columns) {
        return setError(
          "Is file me Date, Symbol, Buy/Sell aur Quantity column nahi mile. Broker se 'Tradebook' ya 'Order history' report download karein (Excel ya CSV).",
        );
      }
      if (parsed.broker !== "other") setBroker(parsed.broker);
      const b = parsed.broker !== "other" ? parsed.broker : broker;
      const existing = new Set((await listTrades()).filter((t) => t.broker === b).map((t) => t.broker_trade_id));
      setSkipped(parsed.skipped);
      setRows(parsed.rows.map((r) => ({ ...r, duplicate: existing.has(r.tradeId) })));
    } catch (e) {
      setError(`File padhne me dikkat: ${(e as Error).message}`);
    }
  }

  async function importRows() {
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      const fresh = rows.filter((r) => !r.duplicate);
      const imp = await db()
        .from("imports")
        .insert({
          user_id: uid,
          source: `${broker}_tradebook`,
          file_name: fileName,
          rows_imported: fresh.length,
          rows_skipped: rows.length - fresh.length + skipped,
        })
        .select("id")
        .single();
      if (imp.error) throw new Error(imp.error.message);
      for (let i = 0; i < fresh.length; i += 500) {
        const { error } = await db()
          .from("trades")
          .upsert(
            fresh.slice(i, i + 500).map((r) => ({
              user_id: uid,
              broker,
              segment: r.segment,
              symbol: r.symbol,
              isin: r.isin,
              trade_date: r.date,
              side: r.side,
              qty: r.qty,
              price: r.price,
              broker_trade_id: r.tradeId,
              import_id: imp.data.id,
            })),
            { onConflict: "user_id,broker,broker_trade_id", ignoreDuplicates: true },
          );
        if (error) throw new Error(error.message);
      }
      setDone(`${fresh.length} trades import ho gaye.`);
      setRows([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const fresh = rows.filter((r) => !r.duplicate).length;
  const seg = (s: string) => rows.filter((r) => r.segment === s).length;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Trades import (Upstox / Groww)</h1>
      <div className="text-sm opacity-80">
        <p className="mb-1">File kaise milegi:</p>
        <ul className="list-disc pl-5">
          <li>
            <b>Upstox:</b> app ya website me Reports &gt; Trade &gt; Tradebook, Equity aur F&amp;O dono ka financial year chunke download karein.
          </li>
          <li>
            <b>Groww:</b> Profile &gt; Reports &gt; Stocks &gt; Order history (ya F&amp;O ke liye Trade history) download karein.
          </li>
        </ul>
        <p className="mt-1">
          Excel (.xlsx) aur CSV dono chalte hain. File sirf aapke browser me padhi jaati hai. Purane saal ke trades bhi daalein, tabhi
          LTCG aur holdings sahi aayenge.
        </p>
      </div>
      <ErrorNote error={error} />
      {done && (
        <p className="rounded-lg bg-emerald-600/10 p-2 text-sm">
          {done}{" "}
          <Link href="/app/portfolio" className="underline">
            Portfolio dekhein
          </Link>
        </p>
      )}
      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Broker">
            <select className={inputCls} value={broker} onChange={(e) => setBroker(e.target.value as Broker)}>
              <option value="upstox">Upstox</option>
              <option value="groww">Groww</option>
              <option value="other">Doosra broker</option>
            </select>
          </Field>
          <Field label="Tradebook file (.xlsx / .csv)">
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className={inputCls}
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            />
          </Field>
        </div>
      </Card>
      {rows.length > 0 && (
        <Card
          title={`Preview: ${rows.length} trades (Equity ${seg("EQ")}, F&O ${seg("FO")}, MF ${seg("MF")})`}
          right={
            <button className={btnCls} disabled={busy || !fresh} onClick={importRows}>
              {busy ? "Import ho raha hai..." : `${fresh} import karein`}
            </button>
          }
        >
          {(rows.length - fresh > 0 || skipped > 0) && (
            <p className="mb-2 text-xs opacity-70">
              {rows.length - fresh > 0 && `${rows.length - fresh} trades pehle se maujood hain, unhe chhod denge. `}
              {skipped > 0 && `${skipped} lines (cancelled ya adhoori) chhodi gayi.`}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Date</th>
                  <th>Symbol</th>
                  <th>Type</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Price</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 300).map((r, i) => (
                  <tr key={i} className={`border-t border-black/5 dark:border-white/10 ${r.duplicate ? "opacity-40" : ""}`}>
                    <td className="py-1 tabular-nums">{r.date}</td>
                    <td className="max-w-48 truncate">
                      {r.symbol} {r.segment !== "EQ" && <span className="text-xs opacity-60">{r.segment}</span>}
                    </td>
                    <td className={r.side === "BUY" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}>{r.side}</td>
                    <td className="text-right tabular-nums">{r.qty}</td>
                    <td className="text-right tabular-nums">₹{r.price.toLocaleString("en-IN")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 300 && <p className="mt-2 text-xs opacity-60">Pehle 300 dikhaye hain, import sab honge.</p>}
          </div>
        </Card>
      )}
    </div>
  );
}
