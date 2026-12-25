"use client";

import { usePendingFile } from "@/lib/pending-file";
import { findClientId, findHolder, markDuplicates, parseTradebook, tradeOverlap, type Broker, type TradeRow } from "@kuberflow/core";
import { readTable } from "@/lib/read-table";
import Link from "next/link";
import { useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { db, listTrades, userId } from "@/lib/db";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import BulkUpload from "@/components/bulk-upload";
import TradeEntry from "@/components/trade-entry";
import { tradesBulk } from "@/lib/bulk";

type Row = TradeRow & { duplicate: boolean };

/** Turns an .xlsx or .csv file into a table of text cells. Runs in the browser only. */
export default function TradeImportPage() {
  const [broker, setBroker] = useState<Broker>("upstox");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [client, setClient] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  /** Broker whose saved trades look like another person's, until the user decides. */
  const [conflict, setConflict] = useState<Broker | null>(null);
  const ownerOf = (c: typeof client) => ({ ids: c.id ? [c.id] : [], name: c.name });

  /** False (and the question is shown) when these trades look like another person's. */
  async function sameOwner(b: Broker, c: typeof client, incoming: TradeRow[], saved: Awaited<ReturnType<typeof savedTrades>>) {
    // "Other" can be several brokers of one person, so only the name is compared.
    const inc = b === "other" ? { ids: [], name: c.name } : { ...ownerOf(c), overlap: tradeOverlap(incoming, saved.filter((t) => t.broker === b)) };
    const ok = await mayBeSaved(db(), await userId(), b, inc);
    if (!ok) {
      setConflict(b);
      setRows([]);
    }
    return ok;
  }

  /** Saved trades in the shape the duplicate check needs. */
  async function savedTrades() {
    return (await listTrades()).map((t) => ({
      broker: t.broker,
      segment: t.segment as string,
      tradeId: t.broker_trade_id,
      date: t.trade_date,
      symbol: t.symbol,
      isin: t.isin,
      side: t.side,
      qty: Number(t.qty),
      price: Number(t.price),
    }));
  }

  usePendingFile("trades", (f) => void onFile(f));

  async function onFile(file: File) {
    setError(null);
    setDone(null);
    setRows([]);
    setConflict(null);
    setFile(file);
    setFileName(file.name);
    try {
      const table = await readTable(file);
      const parsed = parseTradebook(table, file.name);
      if (!parsed.columns) {
        return setError(
          "Could not find Date, Symbol, Buy/Sell and Quantity columns in this file. Please download the 'Tradebook' or 'Order history' report from your broker (Excel or CSV).",
        );
      }
      if (parsed.broker !== "other") setBroker(parsed.broker);
      const b = parsed.broker !== "other" ? parsed.broker : broker;
      const lines = table.map((r) => r.join(" "));
      const c = { id: findClientId(lines), name: findHolder(lines) };
      setClient(c);
      setSkipped(parsed.skipped);
      const saved = await savedTrades();
      if (await sameOwner(b, c, parsed.rows, saved)) setRows(markDuplicates(parsed.rows, saved, b));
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
      const saved = await savedTrades();
      if (!(await sameOwner(broker, client, rows, saved))) return;
      const fresh = markDuplicates(rows, saved, broker).filter((r) => !r.duplicate);
      await rememberOwner(db(), uid, broker, broker === "other" ? { ids: [], name: client.name } : ownerOf(client));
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
      <Card title="Fetch automatically from your broker">
        <p className="text-sm opacity-80">
          Upstox, Zerodha and Groww can send your data straight to KuberFloww. Set it up once on the{" "}
          <Link href="/app/brokers" className="underline">
            Brokers
          </Link>{" "}
          page. For older trades, or Kotak Neo, import the file below.
        </p>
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
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className={inputCls}
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            />
          </Field>
        </div>
      </Card>
      {conflict && (
        <OwnerConflict
          source={conflict}
          onResolved={(how) => {
            setConflict(null);
            if (how === "skip") setDone("Nothing was added. The saved data is unchanged.");
            else if (file) void onFile(file);
          }}
        />
      )}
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
