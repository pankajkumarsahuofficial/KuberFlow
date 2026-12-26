"use client";

import {
  linesToTable,
  parseBankPdfLines,
  parseSalaryTable,
  parseBankTable,
  parseCasLines,
  parseDividendReport,
  parseHoldingsStatement,
  parseMfReport,
  parseTradebook,
} from "@kuberflow/core";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  Card,
  ErrorNote,
  btnCls,
  ghostBtnCls,
  inputCls,
} from "@/components/ui";
import { newGrowwFiles } from "@/components/groww-auto-import";
import { useLoginIds } from "@/components/login-id";
import SourceCard, { GROUPS, fetchResult, type FetchResult } from "@/components/source-card";
import { mayBeSaved } from "@/lib/data-owner";
import { loadDataStatus, type DataStatus } from "@/lib/data-status";
import { db, userId } from "@/lib/db";
import { looksGroww, readHoldings, reportOwner, saveHoldings } from "@/lib/holdings-import";
import { useCanUseRecords } from "@/lib/support";
import { listRecords, openRecord, type RecordFile } from "@/lib/tax-records";
import {
  folderSupported,
  markSeen,
  newDownloads,
  pickFolder,
  savedFolderName,
} from "@/lib/downloads-folder";
import {
  getQueue,
  setPendingFile,
  setQueue,
  subscribeQueue,
  updateItem,
  type ImportKind,
  type QueueItem,
} from "@/lib/pending-file";
import { pdfLines } from "@/lib/pdf";
import { readTable } from "@/lib/read-table";
import { takeSharedFiles } from "@/lib/shared-files";

/** Where each import kind is handled. */
const PAGE: Record<ImportKind, string> = {
  bank: "/app/import",
  trades: "/app/portfolio/import",
  mf: "/app/portfolio/mf-import",
  depository: "/app/portfolio/statement-import",
  ais: "/app/ais",
  form16: "/app/form16",
  holdings: "/app/portfolio/report-import",
  dividends: "/app/portfolio/report-import",
  salary: "/app/salary",
};
const LABEL: Record<ImportKind, string> = {
  bank: "Bank statement",
  trades: "Broker trades",
  mf: "Mutual fund transactions",
  depository: "NSDL/CDSL statement",
  ais: "AIS",
  form16: "Form 16",
  holdings: "Holdings statement",
  dividends: "Dividend report",
  salary: "Salary statement",
};
const noQueue: QueueItem[] = [];

/** Works out which import page a file belongs to. */
async function detect(file: File, password: string): Promise<ImportKind> {
  if (/\.pdf$/i.test(file.name)) {
    const lines = await pdfLines(file, password);
    const text = lines.join("\n");
    if (/annual information statement/i.test(text)) return "ais";
    if (/form\s*no\.?\s*16\b|certificate under section 203/i.test(text))
      return "form16";
    if (
      /\b(nsdl|cdsl)\b/i.test(text) &&
      /demat|beneficiary|dp id|bo id/i.test(text)
    )
      return "depository";
    if (parseCasLines(lines).txns.length > 0) return "mf";
    if (parseSalaryTable(linesToTable(lines)).found) return "salary";
    if (parseBankPdfLines(lines).rows.length >= 2) return "bank";
    throw new Error(
      "This PDF is not one KuberFloww can read. Supported PDFs: mutual fund CAS, NSDL/CDSL statement, AIS, Form 16, bank statement.",
    );
  }
  const table = await readTable(file, password);
  if (parseHoldingsStatement(table).found) return "holdings";
  if (parseDividendReport(table).found) return "dividends";
  if (parseMfReport(table).found) return "mf";
  if (parseSalaryTable(table).found) return "salary";
  if (parseTradebook(table, file.name).columns) return "trades";
  if (parseBankTable(table).columns) return "bank";
  throw new Error(
    "Could not tell what this file is. Supported: broker tradebook or order history, mutual fund transactions, holdings statement, dividend report, salary statement, bank statement (Excel, CSV or PDF).",
  );
}

/** A Groww holdings statement only replaces today's list, so it is saved without a second look. Null: it needs one. */
async function saveGrowwHoldings(file: File): Promise<string | null> {
  const table = await readTable(file);
  if (!looksGroww(file.name, table)) return null;
  const h = await readHoldings(table, true);
  const owner = reportOwner(table, true);
  if (!h?.rows.length || !(await mayBeSaved(db(), await userId(), owner.source, owner))) return null;
  await saveHoldings(h, file.name, owner);
  return `${h.rows.length} ${h.kind === "MF" ? "mutual funds" : "shares"} updated`;
}

export default function SyncPage() {
  const router = useRouter();
  const logins = useLoginIds();
  const canUseRecords = useCanUseRecords();
  const [status, setStatus] = useState<DataStatus | null>(null);
  const [records, setRecords] = useState<RecordFile[] | null>(null);
  /** Groww holdings statements in Tax records that could not be saved by themselves. */
  const [stored, setStored] = useState<RecordFile[]>([]);
  const [results, setResults] = useState<Map<string, FetchResult>>(new Map());
  const [now, setNow] = useState(0);
  const queue = useSyncExternalStore(subscribeQueue, getQueue, () => noQueue);
  const [pw, setPw] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const params = useSearchParams();
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [canFolder, setCanFolder] = useState(false);
  const [found, setFound] = useState<File[] | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser feature check after load
    setCanFolder(folderSupported());
    void savedFolderName().then(setFolder);
  }, []);

  async function connectFolder() {
    setError(null);
    try {
      setFolder(await pickFolder());
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    }
  }

  async function checkFolder() {
    setError(null);
    try {
      const files = await newDownloads();
      setFound(files);
      files.forEach(markSeen);
      if (files.length) void addFiles(files);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const loadStatus = useCallback(async () => {
    const st = await loadDataStatus();
    setStatus(st);
    setNow(Date.now());
  }, []);
  useEffect(() => {
    // A broker's page sends the user back here with the result of the fetch in the address.
    const q = new URLSearchParams(window.location.search);
    const found = GROUPS.flatMap((g) => g.cards).flatMap((c): [string, FetchResult][] => {
      const r = fetchResult(c.id, q);
      return r ? [[c.id, r]] : [];
    });
    if (found.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read the redirect result once
      setResults(new Map(found));
      window.history.replaceState(null, "", window.location.pathname);
    }
    void loadStatus()
      .then(() => {
        // The cards are on the page only now, too late for the browser's own jump to #bank and the like.
        const id = found[0]?.[0] ?? window.location.hash.slice(1);
        if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
      })
      .catch((e) => setError((e as Error).message));
  }, [loadStatus]);
  useEffect(() => {
    if (!canUseRecords) return;
    // Extra information only: the page works without it.
    void listRecords().then(setRecords, () => setRecords(null));
    void newGrowwFiles().then(setStored, () => setStored([]));
  }, [canUseRecords]);

  async function addStored() {
    setError(null);
    try {
      await addFiles(await Promise.all(stored.map(openRecord)));
      setStored([]);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Works out what each file is; files then wait in the list until imported. */
  async function addFiles(files: File[]) {
    if (!files.length) return;
    setError(null);
    const items: QueueItem[] = files.map((file) => ({
      id: `${file.name}|${file.lastModified}|${Math.random()}`,
      file,
      password: "",
      status: "checking",
    }));
    const known = new Set(
      getQueue().map((q) => `${q.file.name}|${q.file.lastModified}`),
    );
    const fresh = items.filter(
      (i) => !known.has(`${i.file.name}|${i.file.lastModified}`),
    );
    setQueue([...getQueue().filter((q) => q.status !== "opened" && q.status !== "saved"), ...fresh]);
    setBusy(true);
    for (const it of fresh) await check(it, "");
    setBusy(false);
  }

  async function check(it: QueueItem, password: string) {
    updateItem(it.id, { status: "checking", error: undefined });
    try {
      const kind = await detect(it.file, password);
      if (kind === "holdings") {
        const done = await saveGrowwHoldings(it.file);
        if (done) {
          updateItem(it.id, { kind, status: "saved", note: done });
          void loadStatus();
          return;
        }
      }
      updateItem(it.id, { kind, password, status: "ready" });
    } catch (e) {
      const msg = (e as Error).message;
      if (/password/i.test(msg))
        updateItem(it.id, {
          status: "password",
          error: password ? "Wrong password" : "Needs the PDF password",
        });
      else updateItem(it.id, { status: "error", error: msg });
    }
  }

  function open(it: QueueItem) {
    if (!it.kind) return;
    updateItem(it.id, { status: "opened" });
    setPendingFile(it.kind, it.file, it.password);
    router.push(PAGE[it.kind]);
  }

  // Files shared to KuberFloww from another app (Gmail, WhatsApp, Files) join the list like picked files.
  useEffect(() => {
    void takeSharedFiles().then((files) => {
      if (files.length) void addFiles(files);
      else if (params.get("shared") === "failed")
        setError("The shared file did not come through. Please choose it below.");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on arrival
  }, []);

  // Coming back from an import page with "import the next file": open it straight away.
  useEffect(() => {
    if (params.get("next") !== "1") return;
    const nextItem = getQueue().find((q) => q.status === "ready");
    if (nextItem) open(nextItem);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on arrival
  }, []);

  const ready = queue.filter((q) => q.status === "ready");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Data: fetch and upload</h1>
        <p className="text-sm opacity-70">
          All your data comes in here. Tap <b>Fetch</b> where it is shown. For the rest, open the site, download the report and choose the file
          below: KuberFloww works out what it is. Anything already saved is skipped.
        </p>
      </div>

      <div id="upload" className="scroll-mt-4">
      <Card title="Bring in files">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            void addFiles([...(e.dataTransfer.files ?? [])]);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center text-sm ${
            drag
              ? "border-emerald-500 bg-emerald-500/10"
              : "border-black/15 dark:border-white/20"
          }`}
        >
          <span className="font-medium">
            {busy ? "Reading…" : "Choose files (many at once is fine)"}
          </span>
          <span className="mt-1 text-xs opacity-60">
            Excel, CSV or PDF: bank statement, tradebook, holdings, mutual fund report or CAS, NSDL/CDSL, AIS, Form 16, salary statement
          </span>
          <input
            type="file"
            multiple
            className="hidden"
            accept=".pdf,.xlsx,.xls,.csv,application/pdf,text/csv"
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
            disabled={busy}
          />
        </label>
        {canFolder && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {folder ? (
              <>
                <button type="button" className={ghostBtnCls} onClick={() => void checkFolder()} disabled={busy}>
                  Pick up new downloads
                </button>
                <span className="text-xs opacity-70">Folder: {folder}</span>
                <button type="button" className="text-xs underline opacity-70" onClick={() => void connectFolder()}>
                  change
                </button>
              </>
            ) : (
              <>
                <button type="button" className={ghostBtnCls} onClick={() => void connectFolder()}>
                  Connect Downloads folder
                </button>
                <span className="text-xs opacity-70">Once connected, one tap picks up every report you downloaded.</span>
              </>
            )}
            {found && found.length === 0 && <span className="text-xs opacity-70">No new reports in the last 3 days.</span>}
          </div>
        )}
        {stored.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <button type="button" className={ghostBtnCls} onClick={() => void addStored()} disabled={busy}>
              Use Groww holdings from Tax records
            </button>
            <span className="text-xs opacity-70 break-all">{stored.map((f) => f.name).join(", ")}</span>
          </div>
        )}
        {queue.length > 0 && (
          <div className="mt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Your files</p>
              {ready.length > 0 && (
                <button
                  type="button"
                  className={btnCls}
                  onClick={() => open(ready[0]!)}
                >
                  Import{" "}
                  {ready.length > 1 ? `all ${ready.length}, one by one` : "it"}
                </button>
              )}
            </div>
            <ul className="mt-1 divide-y divide-black/5 text-sm dark:divide-white/10">
              {queue.map((q) => (
                <li
                  key={q.id}
                  className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="min-w-0 truncate">
                    {q.status === "opened" || q.status === "saved" ? "✓ " : ""}
                    {q.file.name}
                    <span className="ml-2 text-xs opacity-70">
                      {q.status === "checking"
                        ? "checking…"
                        : q.status === "ready"
                          ? `→ ${LABEL[q.kind!]}`
                          : q.status === "opened"
                            ? `${LABEL[q.kind!]}, opened`
                            : q.status === "saved"
                              ? q.note
                              : q.error}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-2">
                    {q.status === "password" && (
                      <form
                        className="flex gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void check(q, pw[q.id] ?? "");
                        }}
                      >
                        <input
                          type="password"
                          autoComplete="off"
                          placeholder="PDF password"
                          className={`${inputCls} !w-36`}
                          value={pw[q.id] ?? ""}
                          onChange={(e) =>
                            setPw({ ...pw, [q.id]: e.target.value })
                          }
                        />
                        <button className={ghostBtnCls}>OK</button>
                      </form>
                    )}
                    {q.status === "ready" && (
                      <button
                        type="button"
                        className={ghostBtnCls}
                        onClick={() => open(q)}
                      >
                        Import
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-xs underline opacity-60"
                      onClick={() =>
                        setQueue(getQueue().filter((x) => x.id !== q.id))
                      }
                    >
                      remove
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {queue.length > 1 && (
              <p className="mt-1 text-xs opacity-60">
                Each file opens in its import page for a quick check. After
                saving, use the green bar at the top to go to the next file.
              </p>
            )}
          </div>
        )}
        <ErrorNote error={error} />
        <p className="mt-2 text-xs opacity-60">
          Files and passwords stay in your browser. They are never uploaded or
          saved.
        </p>
      </Card>
      </div>

      {!status && !error && (
        <p role="status" className="text-sm opacity-70">
          Loading your sources…
        </p>
      )}
      {status &&
        GROUPS.map((g) => (
          <Card key={g.title} title={g.title}>
            <ul className="-my-3 divide-y divide-black/5 dark:divide-white/10">
              {g.cards.map((c) => (
                <SourceCard
                  key={c.id}
                  card={c}
                  status={status}
                  now={now}
                  logins={logins}
                  records={records}
                  result={results.get(c.id) ?? null}
                  onKeys={() => void loadStatus()}
                />
              ))}
            </ul>
          </Card>
        ))}
      <p className="text-sm">
        Something no file has?{" "}
        <Link href="/app/add" className="underline">
          Add it by hand
        </Link>
        . Then{" "}
        <Link href="/app/income" className="underline">
          sort your income
        </Link>{" "}
        and{" "}
        <Link href="/app/checks" className="underline">
          double check
        </Link>
        .
      </p>
    </div>
  );
}
