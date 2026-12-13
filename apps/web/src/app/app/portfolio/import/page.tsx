"use client";

import { markDuplicates, parseCsv, parseTradebook, type Broker, type TradeRow } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db, listTrades, userId } from "@/lib/db";
import BulkUpload from "@/components/bulk-upload";
import TradeEntry from "@/components/trade-entry";
import { tradesBulk } from "@/lib/bulk";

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
  const [upstox, setUpstox] = useState<string | null>(null);
  const [zerodha, setZerodha] = useState<string | null>(null);
  const [groww, setGroww] = useState<string | null>(null);

  // Result of the "Connect Upstox" round trip, passed back in the address bar.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const gs = q.get("groww");
    if (gs) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read the redirect result once
      setGroww(
        gs === "done"
          ? `Groww holdings updated: ${q.get("holdings") ?? 0} shares (see Portfolio).`
          : gs === "not-configured"
            ? "Save your Groww API key and secret in Settings first."
            : `Groww fetch failed (${q.get("reason") ?? "unknown error"}). If Groww asked for approval, approve the key in the Groww app and try again.`,
      );
      window.history.replaceState(null, "", window.location.pathname);
    }
    const zs = q.get("zerodha");
    if (zs) {
      setZerodha(
        zs === "done"
          ? `Zerodha connected. ${q.get("holdings") ?? 0} holdings updated (see Portfolio). ${q.get("found") ?? 0} trades today, ${q.get("added") ?? 0} new added.`
          : zs === "not-configured"
            ? "Save your Zerodha API key in Settings first."
            : zs === "cancelled"
              ? "Zerodha login was cancelled or expired. Please try again."
              : `Zerodha fetch failed (${q.get("reason") ?? "unknown error"}). Please try again, or use the file import below.`,
      );
      window.history.replaceState(null, "", window.location.pathname);
    }
    const st = q.get("upstox");
    if (!st) return;
    const msg =
      st === "done"
        ? `Upstox connected. ${q.get("found") ?? 0} trades found, ${q.get("added") ?? 0} new trades added (the rest were already here).`
        : st === "not-configured"
          ? "Save your Upstox API key in Settings first."
          : st === "no-token"
            ? "Save your Upstox Analytics Token in Settings first."
          : st === "cancelled"
            ? "Upstox login was cancelled or expired. Please try again."
            : `Upstox import failed (${q.get("reason") ?? "unknown error"}). Please try again, or use the file import below.`;
    setUpstox(msg);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  /** Saved trades in the shape the duplicate check needs. */
  async function savedTrades() {
    return (await listTrades()).map((t) => ({
      broker: t.broker,
      tradeId: t.broker_trade_id,
      date: t.trade_date,
      symbol: t.symbol,
      isin: t.isin,
      side: t.side,
      qty: Number(t.qty),
      price: Number(t.price),
    }));
  }

  async function onFile(file: File) {
    setError(null);
    setDone(null);
    setRows([]);
    setFileName(file.name);
    try {
      const parsed = parseTradebook(await readTable(file), file.name);
      if (!parsed.columns) {
        return setError(
          "Could not find Date, Symbol, Buy/Sell and Quantity columns in this file. Please download the 'Tradebook' or 'Order history' report from your broker (Excel or CSV).",
        );
      }
      if (parsed.broker !== "other") setBroker(parsed.broker);
      const b = parsed.broker !== "other" ? parsed.broker : broker;
      setSkipped(parsed.skipped);
      setRows(markDuplicates(parsed.rows, await savedTrades(), b));
    } catch (e) {
      setError(`Could not read the file: ${(e as Error).message}`);
    }
  }

  async function importRows() {
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      // Check again just before saving, in case the same file was imported in another tab meanwhile.
      const fresh = markDuplicates(rows, await savedTrades(), broker).filter((r) => !r.duplicate);
      if (fresh.length === 0) {
        setDone("Nothing new to import: all these trades are already saved.");
        setRows([]);
        return;
      }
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
      setDone(`${fresh.length} trades imported.`);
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
      <h1 className="text-2xl font-semibold">Trades import</h1>
      <Card title="Upstox: automatic import">
        <p className="text-sm opacity-80">
          Log in on Upstox&apos;s own page and Kuberflow fetches your trades for the last 3 financial years (equity, F&amp;O and mutual funds).
          Kuberflow never sees your Upstox password or PIN, and the access is used once and not saved. Run it again any time to pick up new
          trades; duplicates are skipped. First time? Save your Upstox API key in{" "}
          <Link href="/app/settings" className="underline">
            Settings
          </Link>
          .
        </p>
        {upstox && <p className="mt-2 text-sm font-medium">{upstox}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="/api/upstox/connect" className={`${btnCls} inline-block`}>
            Connect Upstox
          </a>
          <a href="/api/upstox/analytics-sync" className={`${ghostBtnCls} inline-block`}>
            Sync with analytics token
          </a>
        </div>
        <p className="mt-1 text-xs opacity-60">Saved an Upstox Analytics Token in Settings? Use Sync, no login needed.</p>
      </Card>
      <Card title="Zerodha: holdings and today’s trades">
        <p className="text-sm opacity-80">
          Log in on Zerodha&apos;s own Kite page and Kuberflow fetches your current holdings and today&apos;s trades. Zerodha does not give older
          trades this way, so import the Console tradebook file below for past years. Kuberflow never sees your Zerodha password, PIN or TOTP,
          and the access is used once and not saved. First time? Save your Kite API key in{" "}
          <Link href="/app/settings" className="underline">
            Settings
          </Link>
          .
        </p>
        {zerodha && <p className="mt-2 text-sm font-medium">{zerodha}</p>}
        <a href="/api/zerodha/connect" className={`${btnCls} mt-3 inline-block`}>
          Connect Zerodha
        </a>
      </Card>
      <Card title="Groww: holdings">
        <p className="text-sm opacity-80">
          Fetches your current Groww share holdings with your own Groww API key. Approve the key in the Groww app once a day when Groww asks.
          Groww does not give trades this way, so import the order history file below for trades. First time? Save your Groww API key in{" "}
          <Link href="/app/settings" className="underline">
            Settings
          </Link>
          .
        </p>
        {groww && <p className="mt-2 text-sm font-medium">{groww}</p>}
        <a href="/api/groww/sync" className={`${btnCls} mt-3 inline-block`}>
          Fetch Groww holdings
        </a>
      </Card>
      <p className="text-sm opacity-70">Groww, Zerodha, Kotak, or Upstox without connecting: import the tradebook file.</p>
      <div className="text-sm opacity-80">
        <p className="mb-1">Where to get the file:</p>
        <ul className="list-disc pl-5">
          <li>
            <b>Upstox:</b> in the app or website, go to Reports &gt; Trade &gt; Tradebook, choose the financial year and download both Equity and F&amp;O.
          </li>
          <li>
            <b>Groww:</b> go to Profile &gt; Reports &gt; Stocks &gt; Order history (or Trade history for F&amp;O) and download it.
          </li>
          <li>
            <b>Zerodha:</b> log in to Console (console.zerodha.com), go to Reports &gt; Tradebook, pick Equity (and F&amp;O), choose the
            dates and download the CSV. Console allows about one year per download, so download each year.
          </li>
          <li>
            <b>Kotak Neo:</b> in the app or website, go to Reports &gt; Trade book (or Transaction statement), choose the dates and
            download the Excel/CSV file.
          </li>
        </ul>
        <p className="mt-1">
          Both Excel (.xlsx) and CSV work. The file is read only in your browser. Please import earlier years too, so that
          LTCG and holdings come out right.
        </p>
      </div>
      <ErrorNote error={error} />
      {done && (
        <p className="rounded-lg bg-emerald-600/10 p-2 text-sm">
          {done}{" "}
          <Link href="/app/portfolio" className="underline">
            View portfolio
          </Link>
        </p>
      )}
      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Broker">
            <select className={inputCls} value={broker} onChange={(e) => setBroker(e.target.value as Broker)}>
              <option value="upstox">Upstox</option>
              <option value="groww">Groww</option>
              <option value="zerodha">Zerodha</option>
              <option value="kotak">Kotak</option>
              <option value="other">Other broker</option>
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
              {busy ? "Importing..." : `Import ${fresh}`}
            </button>
          }
        >
          {(rows.length - fresh > 0 || skipped > 0) && (
            <p className="mb-2 text-xs opacity-70">
              {rows.length - fresh > 0 && `${rows.length - fresh} trades already exist and will be skipped. `}
              {skipped > 0 && `${skipped} lines (cancelled or incomplete) were skipped.`}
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
            {rows.length > 300 && <p className="mt-2 text-xs opacity-60">Showing the first 300. All of them will be imported.</p>}
          </div>
        </Card>
      )}
      <TradeEntry />
      <BulkUpload {...tradesBulk()} />
    </div>
  );
}
