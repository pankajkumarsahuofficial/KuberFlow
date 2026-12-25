"use client";

import { parseDividendReport, parseMfReport, parseTradebook } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { ErrorNote, btnCls, ghostBtnCls } from "@/components/ui";
import { mayBeSaved } from "@/lib/data-owner";
import { db, userId } from "@/lib/db";
import { looksGroww, readHoldings, reportOwner, saveHoldings } from "@/lib/holdings-import";
import { getQueue, setQueue, type ImportKind } from "@/lib/pending-file";
import { readTable } from "@/lib/read-table";
import { useCanUseRecords } from "@/lib/support";
import { latestGrowwHoldings, openRecord, type RecordFile } from "@/lib/tax-records";

const REPORTS_URL = "https://groww.in/user/profile/report";
const ACCEPT = [".xlsx", ".xls", ".csv"];

type Picker = (o: object) => Promise<FileSystemFileHandle[]>;

/** Groww reports that need a look before saving; they go to the Sync page's list. */
function otherKind(table: string[][], name: string): ImportKind | null {
  if (parseDividendReport(table).found) return "dividends";
  if (parseMfReport(table).found) return "mf";
  if (parseTradebook(table, name).columns) return "trades";
  return null;
}

/**
 * Groww has no login that hands data to another app. So the user logs in on Groww's own page, downloads
 * the holdings statements there and picks them here; they are read in the browser and saved straight away.
 */
export default function GrowwFiles() {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  const [queued, setQueued] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** Files not saved yet because the first of them looks like another person's. */
  const [held, setHeld] = useState<File[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const canUseRecords = useCanUseRecords();
  /** Newest Groww holdings statements already kept on the user's own Tax records page. */
  const [stored, setStored] = useState<RecordFile[]>([]);

  useEffect(() => {
    if (!canUseRecords) return;
    // The card works without these files, so a failure here only hides the button.
    latestGrowwHoldings().then(setStored, () => setStored([]));
  }, [canUseRecords]);

  async function importStored() {
    setBusy(true);
    setError(null);
    try {
      await importFiles(await Promise.all(stored.map(openRecord)));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function importFiles(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    setHeld(null);
    setError(null);
    setDone([]);
    setQueued(0);
    const failed: string[] = [];
    for (const [i, file] of files.entries()) {
      try {
        const table = await readTable(file);
        // Picked from the Groww card, so it is Groww's unless another broker's name is on it.
        const other = !looksGroww(file.name, table) && table.slice(0, 10).some((r) => r.some((c) => /\b(upstox|zerodha|kotak|axis ?direct)\b/i.test(c)));
        if (other) throw new Error("this is another broker's file");
        const h = await readHoldings(table, true);
        if (h) {
          if (!h.rows.length) throw new Error("no holdings in this file");
          const owner = reportOwner(table, true);
          if (!(await mayBeSaved(db(), await userId(), "groww", owner))) {
            setHeld(files.slice(i));
            break;
          }
          await saveHoldings(h, file.name, owner);
          setDone((d) => [...d, `${h.rows.length} ${h.kind === "MF" ? "mutual funds" : "shares"} updated`]);
          continue;
        }
        const kind = otherKind(table, file.name);
        if (!kind) throw new Error("not a Groww holdings statement or order history");
        setQueue([...getQueue(), { id: `${file.name}|${file.lastModified}|${Math.random()}`, file, kind, password: "", status: "ready" }]);
        setQueued((n) => n + 1);
      } catch (e) {
        failed.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (failed.length) setError(failed.join(". "));
    setBusy(false);
  }

  /** Opens the file window in Downloads where the browser can (Chrome and Edge on a computer). */
  async function choose() {
    const pick = (window as unknown as { showOpenFilePicker?: Picker }).showOpenFilePicker;
    if (!pick) return input.current?.click();
    try {
      const handles = await pick({ id: "groww-reports", startIn: "downloads", multiple: true, types: [{ description: "Groww reports", accept: { "application/vnd.ms-excel": ACCEPT } }] });
      await importFiles(await Promise.all(handles.map((h) => h.getFile())));
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    }
  }

  return (
    <div
      className={`mt-3 rounded-lg border p-3 text-sm ${drag ? "border-emerald-500 bg-emerald-500/10" : "border-black/10 dark:border-white/10"}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void importFiles([...e.dataTransfer.files]);
      }}
    >
      {stored.length > 0 && (
        <div className="mb-3 border-b border-black/10 pb-3 dark:border-white/10">
          <p className="font-medium">Ready to import from your Tax records</p>
          <ul className="opacity-70">
            {stored.map((f) => (
              <li key={f.name} className="break-words">
                {f.name}
              </li>
            ))}
          </ul>
          <button type="button" className={`${btnCls} mt-1`} onClick={() => void importStored()} disabled={busy}>
            {busy ? "Saving…" : "Import these holdings"}
          </button>
        </div>
      )}
      <ol className="flex flex-col gap-3">
        <li>
          <p className="font-medium">1. Log in on Groww and download two files</p>
          <p className="opacity-70">
            Under Holdings, download <b>Mutual Funds - Holdings statement</b> and <b>Stocks - Holdings statement</b>. Then come back to this tab.
          </p>
          <a href={REPORTS_URL} target="_blank" rel="noreferrer" onClick={() => setOpened(true)} className={`${opened ? ghostBtnCls : btnCls} mt-1 inline-block`}>
            Log in to Groww ↗
          </a>
        </li>
        <li>
          <p className="font-medium">2. Bring them in</p>
          <p className="opacity-70">Select both files together, or drag them onto this box. They are saved straight away.</p>
          <button type="button" className={`${opened ? btnCls : ghostBtnCls} mt-1`} onClick={() => void choose()} disabled={busy}>
            {busy ? "Saving…" : "Choose the downloaded files"}
          </button>
          <input
            ref={input}
            type="file"
            multiple
            className="hidden"
            accept={ACCEPT.join(",")}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void importFiles(files);
            }}
          />
        </li>
      </ol>
      {done.length > 0 && (
        <p className="mt-3 rounded-lg bg-emerald-600/10 p-2 font-medium">
          Done. {done.join(", ")}.{" "}
          <Link href="/app/portfolio" className="underline">
            See Portfolio
          </Link>
        </p>
      )}
      {queued > 0 && (
        <p className="mt-2">
          {queued} more {queued === 1 ? "report needs" : "reports need"} a quick check before saving.{" "}
          <Link href="/app/sync?next=1" className="underline">
            Check and import
          </Link>
        </p>
      )}
      {held && (
        <OwnerConflict
          source="groww"
          onResolved={(how) => {
            const files = held;
            setHeld(null);
            if (how !== "skip") void importFiles(files);
          }}
        />
      )}
      <ErrorNote error={error} />
      <p className="mt-2 text-xs opacity-60">
        No API key or paid plan needed. Your Groww password stays on Groww&apos;s page. For tax on fund sales, also bring Mutual Funds - Order history.
      </p>
    </div>
  );
}
