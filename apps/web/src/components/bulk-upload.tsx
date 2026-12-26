"use client";

import { jsonToTable, parseBulkTable, skipExisting, templateCsv, type BulkColumn, type BulkRow } from "@kuberflow/core";
import { useState } from "react";
import { ErrorNote, btnCls, ghostBtnCls } from "@/components/ui";
import { TABLE_ACCEPT, readTable } from "@/lib/read-table";

/**
 * "Bulk upload" panel used on every data-entry page: download a CSV template, fill it in Excel or
 * Google Sheets, upload it (.xlsx, CSV or JSON), check the preview, save. Rows already saved are skipped.
 */
export default function BulkUpload({
  title,
  fileName,
  columns,
  keyOf,
  existingKeys,
  save,
  onDone,
  note,
}: {
  title: string;
  fileName: string;
  columns: BulkColumn[];
  keyOf: (r: BulkRow) => string;
  existingKeys: () => Promise<string[]>;
  /** Saves the new rows; throw an Error with a readable message on failure. */
  save: (rows: BulkRow[]) => Promise<void>;
  onDone?: () => void;
  note?: string;
}) {
  const [rows, setRows] = useState<BulkRow[] | null>(null);
  const [dups, setDups] = useState(0);
  const [bad, setBad] = useState<{ line: number; message: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function download() {
    const blob = new Blob(["﻿" + templateCsv(columns)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName}-template.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function pick(file: File | undefined) {
    setRows(null);
    setBad([]);
    setMsg(null);
    setError(null);
    if (!file) return;
    setBusy(true);
    try {
      const table = /\.json$/i.test(file.name) ? jsonToTable(await file.text(), columns) : await readTable(file);
      const parsed = parseBulkTable(table, columns);
      if (parsed.missingColumns.length) throw new Error(`Missing columns: ${parsed.missingColumns.join(", ")}. Please start from the template.`);
      const { fresh, duplicates } = skipExisting(parsed.rows, keyOf, await existingKeys());
      setRows(fresh);
      setDups(duplicates);
      setBad(parsed.errors);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!rows?.length) return;
    setBusy(true);
    setError(null);
    try {
      // Check again just before saving, in case the same file was saved in another tab.
      const { fresh, duplicates } = skipExisting(rows, keyOf, await existingKeys());
      if (fresh.length) await save(fresh);
      setMsg(`${fresh.length} added${duplicates + dups ? `, ${duplicates + dups} already here and skipped` : ""}.`);
      setRows(null);
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const show = (v: BulkRow[string]) => (v === null ? "" : String(v));

  return (
    <details className="rounded-xl border border-black/10 p-4 dark:border-white/10">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <ol className="mt-2 list-decimal pl-5 text-sm opacity-80">
        <li>
          Download the template and fill one row per entry in Excel or Google Sheets. Keep the first row (column names) as it is.
        </li>
        <li>Upload it here as Excel (.xlsx), CSV or JSON. Check the preview, then save.</li>
        <li>Uploading the same file again is safe: entries already saved are skipped.</li>
      </ol>
      {note && <p className="mt-1 text-xs opacity-60">{note}</p>}
      <p className="mt-2 text-xs opacity-60">
        Columns:{" "}
        {columns
          .map((c) => `${c.label}${c.required ? "" : " (optional)"}${c.choices ? ` [${c.choices.join(" / ")}]` : ""}${c.type === "date" ? " [DD-MM-YYYY]" : c.type === "month" ? " [MM-YYYY]" : ""}`)
          .join(", ")}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={ghostBtnCls} onClick={download}>
          Download template
        </button>
        <input type="file" aria-label="Filled template" accept={TABLE_ACCEPT} className="max-w-full py-1 text-sm" onChange={(e) => void pick(e.target.files?.[0])} disabled={busy} />
      </div>
      <ErrorNote error={error} />
      {msg && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{msg}</p>}
      {bad.length > 0 && (
        <div className="mt-2 text-sm text-amber-700 dark:text-amber-400">
          {bad.length} row(s) have problems and will not be saved:
          <ul className="list-disc pl-5 text-xs">
            {bad.slice(0, 10).map((b) => (
              <li key={b.line}>
                Row {b.line}: {b.message}
              </li>
            ))}
            {bad.length > 10 && <li>…and {bad.length - 10} more</li>}
          </ul>
        </div>
      )}
      {rows && (
        <div className="mt-3">
          <p className="text-sm">
            {rows.length} new {rows.length === 1 ? "entry" : "entries"} ready{dups ? `, ${dups} already saved (will be skipped)` : ""}.
          </p>
          {rows.length > 0 && (
            <>
              <div className="mt-2 max-h-64 overflow-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left opacity-60">
                      {columns.map((c) => (
                        <th key={c.key} className="pr-2">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 50).map((r, i) => (
                      <tr key={i} className="border-t border-black/5 dark:border-white/10">
                        {columns.map((c) => (
                          <td key={c.key} className="py-1 pr-2">
                            {show(r[c.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 50 && <p className="text-xs opacity-60">Showing first 50.</p>}
              </div>
              <button type="button" className={`${btnCls} mt-3`} onClick={() => void confirm()} disabled={busy}>
                {busy ? "Saving…" : `Save ${rows.length} ${rows.length === 1 ? "entry" : "entries"}`}
              </button>
            </>
          )}
        </div>
      )}
    </details>
  );
}
