"use client";

import { parseBankTable, parseCasLines, parseDividendReport, parseHoldingsStatement, parseMfReport, parseTradebook } from "@kuberflow/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, ErrorNote, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db } from "@/lib/db";
import { folderSupported, markSeen, newDownloads, pickFolder, savedFolderName } from "@/lib/downloads-folder";
import { setPendingFile, type ImportKind } from "@/lib/pending-file";
import { pdfLines } from "@/lib/pdf";
import { readTable } from "@/lib/read-table";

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
};

interface Source {
  name: string;
  what: string;
  /** Pulled straight from the broker, no file needed. */
  fetch?: { label: string; href: string; needs?: string };
  /** Used instead of `fetch` when this saved token exists (no login). */
  tokenFetch?: { href: string; needs: string };
  /** Opens the site's own page where the report is downloaded. */
  open?: { label: string; href: string };
  /** Exactly what to click on that site. */
  steps?: string;
  /** imports.source / statement_holdings.source values that count as "synced". */
  marks: string[];
}

const SOURCES: Source[] = [
  {
    name: "Upstox",
    what: "Shares, mutual funds and 3 years of trades",
    fetch: { label: "Fetch", href: "/api/upstox/connect" },
    tokenFetch: { href: "/api/upstox/analytics-sync", needs: "upstox_analytics" },
    marks: ["upstox_api", "upstox", "upstox_analytics", "upstox_tradebook"],
  },
  {
    name: "Zerodha",
    what: "Holdings and today's trades; older trades from the tradebook",
    fetch: { label: "Fetch", href: "/api/zerodha/connect", needs: "zerodha" },
    open: { label: "Open Console tradebook", href: "https://console.zerodha.com/reports/tradebook" },
    steps: "Pick the date range, click Download, choose XLSX.",
    marks: ["zerodha", "zerodha_api", "zerodha_tradebook"],
  },
  {
    name: "Groww: share holdings (API)",
    what: "Current share holdings with your Groww API key",
    fetch: { label: "Fetch", href: "/api/groww/sync", needs: "groww" },
    marks: ["groww"],
  },
  ...(
    [
      ["Groww: Mutual Funds order history", "All fund buys/sells (for gains and tax)", "Transactions → Mutual Funds - Order history. Pick the full period.", ["mf_report"]],
      ["Groww: Stocks order history", "All share trades", "Transactions → Stocks - Order history. Pick the full period.", ["groww_tradebook"]],
      ["Groww: Mutual Funds holdings statement", "What you hold today in funds", "Holdings → Mutual Funds - Holdings statement.", ["groww_mf"]],
      ["Groww: Stocks holdings statement", "What you hold today in shares", "Holdings → Stocks - Holdings statement.", ["groww_statement"]],
      ["Groww: Dividend report", "Dividends received (for tax)", "Profit & Loss → Dividend report. Set From to 1 Apr of the year.", ["dividend_report"]],
    ] as [string, string, string, string[]][]
  ).map(([name, what, steps, marks]) => ({
    name,
    what,
    open: { label: "Open Groww reports", href: "https://groww.in/user/profile/report" },
    steps: `${steps} Click Download (Excel).`,
    marks,
  })),
  {
    name: "Kotak Neo",
    what: "Trades (Kotak's API needs MPIN, which Kuberflow never asks for)",
    open: { label: "Open Kotak Neo", href: "https://neo.kotaksecurities.com/" },
    steps: "Reports → Trade book → pick dates → Download (Excel or CSV).",
    marks: ["kotak_tradebook"],
  },
  {
    name: "All mutual funds (CAS)",
    what: "Every fund from every app, in one statement",
    open: { label: "Open MF Central", href: "https://www.mfcentral.com/" },
    steps: "Log in → Reports → CAS → Detailed, full period. The PDF comes by email; its password is the one you set.",
    marks: ["cas_pdf"],
  },
  {
    name: "Demat statement (NSDL/CDSL)",
    what: "All shares and funds held in demat",
    open: { label: "Open NSDL CAS", href: "https://nsdlcas.nsdl.com/" },
    steps: "Monthly CAS comes by email; or request it here. Password is usually your PAN + date of birth.",
    marks: ["nsdl", "cdsl", "depository"],
  },
  {
    name: "Income tax AIS",
    what: "Checks your figures against the tax department's (nothing is saved)",
    open: { label: "Open income tax portal", href: "https://eportal.incometax.gov.in/iec/foservices/#/login" },
    steps: "Log in → e-File → Income Tax Returns → View AIS → AIS → Download PDF. Password: PAN in small letters + date of birth (DDMMYYYY).",
    marks: ["ais"],
  },
  {
    name: "Form 16",
    what: "Salary and TDS from your employer",
    steps: "Get the PDF from your employer's HR/payroll portal.",
    marks: ["form16"],
  },
  {
    name: "Bank account",
    what: "Spending and income",
    steps: "Net banking → Account statement → pick dates → Download as Excel or CSV.",
    marks: ["bank_csv"],
  },
];

/** Works out which import page a file belongs to. */
async function detect(file: File, password: string): Promise<ImportKind> {
  if (/\.pdf$/i.test(file.name)) {
    const lines = await pdfLines(file, password);
    const text = lines.join("\n");
    if (/annual information statement/i.test(text)) return "ais";
    if (/form\s*no\.?\s*16\b|certificate under section 203/i.test(text)) return "form16";
    if (/\b(nsdl|cdsl)\b/i.test(text) && /demat|beneficiary|dp id|bo id/i.test(text)) return "depository";
    if (parseCasLines(lines).txns.length > 0) return "mf";
    throw new Error("This PDF is not one Kuberflow can read. Supported PDFs: mutual fund CAS, NSDL/CDSL statement, AIS, Form 16.");
  }
  const table = await readTable(file);
  if (parseHoldingsStatement(table).found) return "holdings";
  if (parseDividendReport(table).found) return "dividends";
  if (parseMfReport(table).found) return "mf";
  if (parseTradebook(table, file.name).columns) return "trades";
  if (parseBankTable(table).columns) return "bank";
  throw new Error("Could not tell what this file is. Supported: broker tradebook or order history, mutual fund transactions, holdings statement, dividend report, bank statement (Excel or CSV).");
}

const fmtDate = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function SyncPage() {
  const router = useRouter();
  const [last, setLast] = useState<Map<string, string>>(new Map());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [needPw, setNeedPw] = useState(false);
  const [busy, setBusy] = useState(false);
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
      if (files.length === 1) {
        markSeen(files[0]!);
        pick(files[0]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void (async () => {
      const [imp, hold, creds, f16] = await Promise.all([
        db().from("imports").select("source,created_at").order("created_at", { ascending: false }).limit(500),
        db().from("statement_holdings").select("source,as_on").order("as_on", { ascending: false }).limit(200),
        db().from("broker_credentials").select("broker"),
        db().from("form16").select("created_at").order("created_at", { ascending: false }).limit(1),
      ]);
      const m = new Map<string, string>();
      const put = (k: string, d: string | undefined) => {
        if (d && (!m.has(k) || m.get(k)! < d)) m.set(k, d);
      };
      for (const r of imp.data ?? []) put(r.source, r.created_at);
      for (const r of hold.data ?? []) put(r.source, r.as_on);
      put("form16", f16.data?.[0]?.created_at);
      setLast(m);
      setSaved(new Set((creds.data ?? []).map((c) => c.broker)));
    })();
  }, []);

  async function go(f: File, pw: string) {
    setBusy(true);
    setError(null);
    try {
      const kind = await detect(f, pw);
      setPendingFile(kind, f, pw);
      router.push(PAGE[kind]);
    } catch (e) {
      const msg = (e as Error).message;
      if (/password/i.test(msg)) {
        setNeedPw(true);
        setError(pw ? "Wrong password. Try again." : "This PDF has a password. Type it below and press Import.");
      } else setError(msg);
      setBusy(false);
    }
  }

  function pick(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setNeedPw(false);
    setPassword("");
    void go(f, "");
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Sync everything</h1>
        <p className="text-sm opacity-70">
          One place for all your data. Use <b>Fetch</b> where it is shown (no file needed). For the rest, click <b>Open</b>, download the report on that site, and
          drop the file in the box below: Kuberflow works out what it is and imports it. Anything already imported is skipped.
        </p>
      </div>

      {canFolder && (
        <Card title="Fastest: let Kuberflow pick up your downloads">
          <p className="text-sm opacity-80">
            Connect your Downloads folder once. Then: click <b>Open</b> on a source below, download the report there, come back and press <b>Import new
            downloads</b>. Kuberflow finds the new file and imports it. Files are read in this browser only; nothing is uploaded.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {folder ? (
              <>
                <button type="button" className={btnCls} onClick={() => void checkFolder()} disabled={busy}>
                  Import new downloads
                </button>
                <span className="text-xs opacity-60">Folder: {folder}</span>
                <button type="button" className="text-xs underline opacity-70" onClick={() => void connectFolder()}>
                  change
                </button>
              </>
            ) : (
              <button type="button" className={btnCls} onClick={() => void connectFolder()}>
                Connect Downloads folder
              </button>
            )}
          </div>
          {found && found.length === 0 && <p className="mt-2 text-sm opacity-70">No new reports in the last 3 days. Download one first, then try again.</p>}
          {found && found.length > 1 && (
            <ul className="mt-2 divide-y divide-black/5 text-sm dark:divide-white/10">
              {found.map((f) => (
                <li key={f.name + f.lastModified} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="truncate">
                    {f.name} <span className="text-xs opacity-60">{new Date(f.lastModified).toLocaleString("en-IN")}</span>
                  </span>
                  <button
                    type="button"
                    className={ghostBtnCls}
                    onClick={() => {
                      markSeen(f);
                      pick(f);
                    }}
                  >
                    Import
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card title="Or drop any downloaded file here">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            pick(e.dataTransfer.files?.[0]);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center text-sm ${
            drag ? "border-emerald-500 bg-emerald-500/10" : "border-black/15 dark:border-white/20"
          }`}
        >
          <span className="font-medium">{busy ? "Reading…" : file ? file.name : "Drop a file, or click to choose"}</span>
          <span className="mt-1 text-xs opacity-60">Excel, CSV or PDF: tradebook, mutual fund report or CAS, NSDL/CDSL, AIS, Form 16, bank statement</span>
          <input type="file" className="hidden" accept=".pdf,.xlsx,.csv,application/pdf,text/csv" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} />
        </label>
        {needPw && file && (
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void go(file, password);
            }}
          >
            <input type="password" autoComplete="off" placeholder="PDF password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className={btnCls} disabled={busy || !password}>
              Import
            </button>
          </form>
        )}
        <ErrorNote error={error} />
        <p className="mt-2 text-xs opacity-60">Files and passwords stay in your browser. They are never uploaded or saved.</p>
      </Card>

      <Card title="Your sources">
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {SOURCES.map((s) => {
            const when = s.marks.map((k) => last.get(k)).filter(Boolean).sort().pop();
            const canFetch = s.fetch && (!s.fetch.needs || saved.has(s.fetch.needs));
            const fetchHref = s.tokenFetch && saved.has(s.tokenFetch.needs) ? s.tokenFetch.href : s.fetch?.href;
            return (
              <li key={s.name} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="font-medium">
                    {when ? <span className="mr-1 text-emerald-600">✓</span> : <span className="mr-1 opacity-40">○</span>}
                    {s.name}
                    <span className="ml-2 text-xs font-normal opacity-60">{when ? `last synced ${fmtDate(when)}` : "not synced yet"}</span>
                  </div>
                  <div className="text-xs opacity-70">{s.what}</div>
                  {s.steps && <div className="text-xs opacity-70">On the site: {s.steps}</div>}
                  {s.fetch && !canFetch && (
                    <div className="text-xs opacity-70">
                      To fetch without a file, save your API key on{" "}
                      <Link href="/app/brokers" className="underline">
                        Brokers
                      </Link>
                      .
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  {canFetch && (
                    <a href={fetchHref} className={btnCls}>
                      {s.fetch!.label}
                    </a>
                  )}
                  {s.open && (
                    <a href={s.open.href} target="_blank" rel="noreferrer" className={ghostBtnCls}>
                      {s.open.label} ↗
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
