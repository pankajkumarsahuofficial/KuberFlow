"use client";

import { usePendingFile } from "@/lib/pending-file";
import { findClientId, findHolder, markDuplicates, parseTradebook, splitBookings, tradeOverlap, type Broker, type TradeRow } from "@kuberflow/core";
import { readTable } from "@/lib/read-table";
import { useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { NoFile, Saved } from "@/components/import-step";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { db, listTrades, userId } from "@/lib/db";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";

type Row = TradeRow & { duplicate: boolean };

/** Checks a broker's tradebook or order history and saves the new trades. */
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

  /** Entries that only book a split of shares already saved count as saved too: they would add those shares twice. */
  function marked(incoming: TradeRow[], saved: Awaited<ReturnType<typeof savedTrades>>, b: Broker) {
    const booked = new Set(splitBookings(incoming, saved));
    return markDuplicates(incoming, saved, b).map((r, i) => (booked.has(incoming[i]!) ? { ...r, duplicate: true } : r));
  }

  usePendingFile("trades", (f) => void onFile(f));

  /** chosen: the broker picked by the user, for a file that does not say whose it is. */
  async function onFile(file: File, chosen?: Broker) {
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
      const b = chosen ?? (parsed.broker !== "other" ? parsed.broker : broker);
      setBroker(b);
      const lines = table.map((r) => r.join(" "));
      const c = { id: findClientId(lines), name: findHolder(lines) };
      setClient(c);
      setSkipped(parsed.skipped);
      const saved = await savedTrades();
      if (await sameOwner(b, c, parsed.rows, saved)) setRows(marked(parsed.rows, saved, b));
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
      const fresh = marked(rows, saved, broker).filter((r) => !r.duplicate);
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
      <h1 className="text-2xl font-semibold">Check trades</h1>
      <p className="text-sm opacity-70">
        Check the broker and the trades, then save. The file is read only in your browser. Bring in earlier years too, so that long-term gains and holdings come out right.
      </p>
      <ErrorNote error={error} />
      {done && <Saved text={done} href="/app/portfolio" link="View portfolio" />}
      {!file && <NoFile what="a broker's tradebook or order history" help="upstox" />}
      {file && !done && (
        <Card title={fileName}>
          <Field label="Broker">
            <select className={inputCls} value={broker} disabled={busy} onChange={(e) => void onFile(file, e.target.value as Broker)}>
              <option value="upstox">Upstox</option>
              <option value="groww">Groww</option>
              <option value="zerodha">Zerodha</option>
              <option value="kotak">Kotak</option>
              <option value="other">Other broker</option>
            </select>
          </Field>
        </Card>
      )}
      {conflict && (
        <OwnerConflict
          source={conflict}
          onResolved={(how) => {
            setConflict(null);
            if (how === "skip") setDone("Nothing was added. The saved data is unchanged.");
            else if (file) void onFile(file, broker);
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
    </div>
  );
}
