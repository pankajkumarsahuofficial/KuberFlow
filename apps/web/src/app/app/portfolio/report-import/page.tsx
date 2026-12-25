"use client";

import { bulkKey, parseDividendReport, skipExisting, type DividendRow } from "@kuberflow/core";
import Link from "next/link";
import { useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { db, userId } from "@/lib/db";
import { looksGroww, readHoldings, reportOwner, saveHoldings, type Holdings, type ReportOwner } from "@/lib/holdings-import";
import { usePendingFile } from "@/lib/pending-file";
import { readTable } from "@/lib/read-table";

type Parsed =
  | ({ type: "holdings" } & Holdings)
  | { type: "dividends"; rows: (DividendRow & { duplicate: boolean })[] };

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const SOURCE_LABEL: Record<string, string> = { groww_statement: "Groww shares", groww_mf: "Groww mutual funds", broker_statement: "Broker statement", mf_statement: "Mutual fund statement" };

/** Holdings statements and dividend reports from Groww's Reports page (or similar Excel/CSV files). */
export default function ReportImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [owner, setOwner] = useState<ReportOwner>({ source: "person", ids: [], name: null });
  const [conflict, setConflict] = useState(false);

  usePendingFile("holdings", (f) => void read(f));
  usePendingFile("dividends", (f) => void read(f));

  async function savedDividendKeys() {
    const { data, error } = await db().from("dividends").select("symbol,pay_date,gross_paise");
    if (error) throw new Error(error.message);
    return (data ?? []).map((d) => bulkKey(String(d.symbol).toUpperCase(), d.pay_date, Number(d.gross_paise) / 100));
  }

  async function read(f: File) {
    setFile(f);
    setParsed(null);
    setConflict(false);
    setDone(null);
    setError(null);
    setBusy(true);
    try {
      const table = await readTable(f);
      const groww = looksGroww(f.name, table);
      const who = reportOwner(table, groww);
      setOwner(who);
      if (!(await mayBeSaved(db(), await userId(), who.source, who))) return setConflict(true);
      const h = await readHoldings(table, groww);
      if (h) return setParsed({ type: "holdings", ...h });
      const d = parseDividendReport(table);
      if (d.found) {
        const keyOf = (r: DividendRow) => bulkKey(r.symbol.toUpperCase(), r.date, r.gross);
        const { fresh } = skipExisting(d.rows, keyOf, await savedDividendKeys());
        const freshSet = new Set(fresh);
        return setParsed({ type: "dividends", rows: d.rows.map((r) => ({ ...r, duplicate: !freshSet.has(r) })) });
      }
      throw new Error("This is not a holdings statement or dividend report. For order history use Import trades or Mutual fund import.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!parsed) return;
    setBusy(true);
    setError(null);
    try {
      if (parsed.type === "holdings") {
        await saveHoldings(parsed, file?.name ?? "", owner);
        setDone(`${parsed.rows.length} holdings saved. They show on Portfolio.`);
      } else {
        const uid = await userId();
        // Check again just before saving.
        const keyOf = (r: DividendRow) => bulkKey(r.symbol.toUpperCase(), r.date, r.gross);
        const { fresh } = skipExisting(parsed.rows.filter((r) => !r.duplicate), keyOf, await savedDividendKeys());
        if (fresh.length) {
          const { error } = await db()
            .from("dividends")
            .insert(fresh.map((r) => ({ user_id: uid, symbol: r.symbol, pay_date: r.date, gross_paise: Math.round(r.gross * 100), tds_paise: Math.round(r.tds * 100) })));
          if (error) throw new Error(error.message);
        }
        await db().from("imports").insert({ user_id: uid, source: "dividend_report", file_name: file?.name ?? "", rows_imported: fresh.length, rows_skipped: parsed.rows.length - fresh.length });
        setDone(`${fresh.length} dividends added${parsed.rows.length - fresh.length ? `, ${parsed.rows.length - fresh.length} already here` : ""}.`);
        await rememberOwner(db(), uid, owner.source, owner);
      }
      setParsed(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Holdings and dividend reports</h1>
        <p className="text-sm opacity-70">
          Upload a <b>holdings statement</b> (stocks or mutual funds) or a <b>dividend report</b> in Excel or CSV, for example from Groww → Profile → Reports. The
          file is read in your browser only.
        </p>
      </div>
      <Card>
        <Field label="Report file (.xlsx or CSV)">
          <input type="file" accept=".xlsx,.xls,.csv,text/csv" className={inputCls} onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} disabled={busy} />
        </Field>
      </Card>
      <ErrorNote error={error} />
      {done && (
        <p className="rounded-lg bg-emerald-600/10 p-2 text-sm">
          {done}{" "}
          <Link href={parsed?.type === "dividends" ? "/app/dividends" : "/app/portfolio"} className="underline">
            Open
          </Link>
        </p>
      )}
      {conflict && (
        <OwnerConflict
          source={owner.source}
          onResolved={(how) => {
            setConflict(false);
            if (how === "skip") setDone("Nothing was added. The saved data is unchanged.");
            else if (file) void read(file);
          }}
        />
      )}
      {parsed?.type === "holdings" && (
        <Card
          title={`${SOURCE_LABEL[parsed.source] ?? "Holdings"}: ${parsed.rows.length} holdings · ${inr(parsed.rows.reduce((n, r) => n + r.valuePaise, 0) / 100)}`}
          right={
            <button className={btnCls} disabled={busy || !parsed.rows.length} onClick={() => void save()}>
              Save
            </button>
          }
        >
          {parsed.unmatched > 0 && <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">{parsed.unmatched} without an ISIN; they are saved by name.</p>}
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {parsed.rows.map((r) => (
              <li key={r.isin || r.name} className="flex justify-between gap-2 py-1.5">
                <span>{r.name}</span>
                <span className="tabular-nums">
                  {r.qty} × {r.price.toFixed(2)} = {inr(r.valuePaise / 100)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {parsed?.type === "dividends" && (
        <Card
          title={`${parsed.rows.length} dividends · ${inr(parsed.rows.reduce((n, r) => n + r.gross, 0))}`}
          right={
            <button className={btnCls} disabled={busy || parsed.rows.every((r) => r.duplicate)} onClick={() => void save()}>
              Save {parsed.rows.filter((r) => !r.duplicate).length}
            </button>
          }
        >
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {parsed.rows.map((r, i) => (
              <li key={i} className={`flex justify-between gap-2 py-1.5 ${r.duplicate ? "opacity-50" : ""}`}>
                <span>
                  {r.date} · {r.symbol}
                  {r.duplicate ? " (already here)" : ""}
                </span>
                <span className="tabular-nums">
                  {inr(r.gross)}
                  {r.tds ? ` (TDS ${inr(r.tds)})` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
