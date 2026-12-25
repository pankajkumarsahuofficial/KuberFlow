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
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Card,
  ErrorNote,
  btnCls,
  ghostBtnCls,
  inputCls,
} from "@/components/ui";
import LoginId, { useLoginIds } from "@/components/login-id";
import { db } from "@/lib/db";
import type { LoginSite } from "@/lib/saved-data";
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
  /** Which data this source fills, to show "data till" (see coverage keys loaded below). */
  till?: string[];
}

const SOURCES: Source[] = [
  {
    name: "Upstox",
    till: ["trades:upstox", "hold:upstox"],
    what: "Shares, mutual funds and 3 years of trades",
    fetch: { label: "Fetch", href: "/api/upstox/connect" },
    tokenFetch: {
      href: "/api/upstox/analytics-sync",
      needs: "upstox_analytics",
    },
    marks: ["upstox_api", "upstox", "upstox_analytics", "upstox_tradebook"],
  },
  {
    name: "Zerodha",
    till: ["trades:zerodha", "hold:zerodha"],
    what: "Holdings and today's trades; older trades from the tradebook",
    fetch: { label: "Fetch", href: "/api/zerodha/connect", needs: "zerodha" },
    open: {
      label: "Open Console tradebook",
      href: "https://console.zerodha.com/reports/tradebook",
    },
    steps: "Pick the date range, click Download, choose XLSX.",
    marks: ["zerodha", "zerodha_api", "zerodha_tradebook"],
  },
  {
    name: "Groww: share holdings (API)",
    till: ["hold:groww"],
    what: "Current share holdings with your Groww API key",
    fetch: { label: "Fetch", href: "/api/groww/sync", needs: "groww" },
    marks: ["groww"],
  },
  ...(
    [
      [
        "Groww: Mutual Funds order history",
        "All fund buys/sells (for gains and tax)",
        "Transactions → Mutual Funds - Order history. Pick the full period.",
        ["mf_report"],
      ],
      [
        "Groww: Stocks order history",
        "All share trades",
        "Transactions → Stocks - Order history. Pick the full period.",
        ["groww_tradebook"],
      ],
      [
        "Groww: Mutual Funds holdings statement",
        "What you hold today in funds",
        "Holdings → Mutual Funds - Holdings statement.",
        ["groww_mf"],
      ],
      [
        "Groww: Stocks holdings statement",
        "What you hold today in shares",
        "Holdings → Stocks - Holdings statement.",
        ["groww_statement"],
      ],
      [
        "Groww: Dividend report",
        "Dividends received (for tax)",
        "Profit & Loss → Dividend report. Set From to 1 Apr of the year.",
        ["dividend_report"],
      ],
    ] as [string, string, string, string[]][]
  ).map(([name, what, steps, marks]) => ({
    name,
    what,
    till:
      marks[0] === "mf_report"
        ? ["trades:cas"]
        : marks[0] === "groww_tradebook"
          ? ["trades:groww"]
          : marks[0] === "dividend_report"
            ? ["dividends"]
            : marks.map((m) => `hold:${m}`),
    open: {
      label: "Open Groww reports",
      href: "https://groww.in/user/profile/report",
    },
    steps: `${steps} Click Download (Excel).`,
    marks,
  })),
  {
    name: "Kotak Neo",
    till: ["trades:kotak"],
    what: "Trades (Kotak's API needs MPIN, which Kuberflow never asks for)",
    open: { label: "Open Kotak Neo", href: "https://neo.kotaksecurities.com/" },
    steps: "Reports → Trade book → pick dates → Download (Excel or CSV).",
    marks: ["kotak_tradebook"],
  },
  {
    name: "All mutual funds (CAS)",
    till: ["trades:cas"],
    what: "Every fund from every app, in one statement",
    open: { label: "Open MF Central", href: "https://www.mfcentral.com/" },
    steps:
      "Log in → Reports → CAS → Detailed, full period. The PDF comes by email; its password is the one you set.",
    marks: ["cas_pdf"],
  },
  {
    name: "Demat statement (NSDL/CDSL)",
    till: ["hold:nsdl", "hold:cdsl", "hold:depository"],
    what: "All shares and funds held in demat",
    open: { label: "Open NSDL CAS", href: "https://nsdlcas.nsdl.com/" },
    steps:
      "Monthly CAS comes by email; or request it here. Password is usually your PAN + date of birth.",
    marks: ["nsdl", "cdsl", "depository"],
  },
  {
    name: "Income tax AIS",
    what: "Checks your figures against the tax department's (nothing is saved)",
    open: {
      label: "Open income tax portal",
      href: "https://eportal.incometax.gov.in/iec/foservices/#/login",
    },
    steps:
      "Log in → e-File → Income Tax Returns → View AIS → AIS → Download PDF. Password: PAN in small letters + date of birth (DDMMYYYY).",
    marks: ["ais"],
  },
  {
    name: "Form 16",
    till: ["form16"],
    what: "Salary and TDS from your employer",
    steps: "Get the PDF from your employer's HR/payroll portal.",
    marks: ["form16"],
  },
  {
    name: "CG e-Kosh salary statement",
    till: ["salary"],
    what: "Month-wise pay, GPF/NPS, income tax deducted (Chhattisgarh government employees)",
    open: {
      label: "Open e-Kosh report",
      href: "https://ekoshonline.cg.gov.in/employeecorner/Reports/RptYearlySalDeduction.aspx",
    },
    steps:
      "Log in to e-Kosh Employee Corner → Yearly Salary / Deduction report → pick the financial year → Show → export or save as Excel (or PDF). Then drop the file below.",
    marks: ["salary_statement"],
  },
  {
    name: "Bank account",
    till: ["bank"],
    what: "Spending and income",
    steps:
      "Net banking → Account statement → pick dates → Download as Excel or CSV.",
    marks: ["bank_csv"],
  },
];

/** Sources whose site has a login ID worth saving (shown once per site). */
const LOGIN_SITE: Record<string, [LoginSite, string]> = {
  Upstox: ["upstox", "Upstox"],
  Zerodha: ["zerodha", "Zerodha"],
  "Groww: share holdings (API)": ["groww", "Groww"],
  "Kotak Neo": ["kotak", "Kotak Neo"],
  "Income tax AIS": ["incometax", "Income tax portal"],
  "CG e-Kosh salary statement": ["ekosh", "CG e-Kosh"],
};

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
      "This PDF is not one Kuberflow can read. Supported PDFs: mutual fund CAS, NSDL/CDSL statement, AIS, Form 16, bank statement.",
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

const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function SyncPage() {
  const router = useRouter();
  const logins = useLoginIds();
  const [last, setLast] = useState<Map<string, string>>(new Map());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [cover, setCover] = useState<Map<string, string>>(new Map());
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

  useEffect(() => {
    void (async () => {
      const [imp, hold, creds, f16] = await Promise.all([
        db()
          .from("imports")
          .select("source,created_at")
          .order("created_at", { ascending: false })
          .limit(500),
        db()
          .from("statement_holdings")
          .select("source,as_on")
          .order("as_on", { ascending: false })
          .limit(200),
        db().from("broker_credentials").select("broker"),
        db()
          .from("form16")
          .select("created_at")
          .order("created_at", { ascending: false })
          .limit(1),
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

      // "Data till": the latest date each kind of data reaches.
      const c = new Map<string, string>();
      const latest = async (
        table: string,
        col: string,
        filter?: [string, string],
      ) => {
        let q = db()
          .from(table)
          .select(col)
          .order(col, { ascending: false })
          .limit(1);
        if (filter) q = q.eq(filter[0], filter[1]);
        const r = await q;
        return (
          (r.data ?? [])[0] as unknown as Record<string, string> | undefined
        )?.[col];
      };
      const brokers = ["upstox", "zerodha", "groww", "kotak", "cas"];
      const [tr, div, bank] = await Promise.all([
        Promise.all(
          brokers.map((b) => latest("trades", "trade_date", ["broker", b])),
        ),
        latest("dividends", "pay_date"),
        latest("transactions", "txn_date"),
      ]);
      const sal = await latest("payslips", "month");
      if (sal) c.set("salary", sal);
      brokers.forEach((b, i) => tr[i] && c.set(`trades:${b}`, tr[i]!));
      if (div) c.set("dividends", div);
      if (bank) c.set("bank", bank);
      for (const r of hold.data ?? [])
        if (!c.has(`hold:${r.source}`)) c.set(`hold:${r.source}`, r.as_on);
      const fy = (f16.data?.[0] as { created_at?: string } | undefined)
        ?.created_at;
      if (fy) c.set("form16", fy);
      setCover(c);
      setNow(Date.now());
    })();
  }, []);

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
    setQueue([...getQueue().filter((q) => q.status !== "opened"), ...fresh]);
    setBusy(true);
    for (const it of fresh) await check(it, "");
    setBusy(false);
  }

  async function check(it: QueueItem, password: string) {
    updateItem(it.id, { status: "checking", error: undefined });
    try {
      const kind = await detect(it.file, password);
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

  // Files shared to Kuberflow from another app (Gmail, WhatsApp, Files) join the list like picked files.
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
        <h1 className="text-2xl font-semibold">Sync everything</h1>
        <p className="text-sm opacity-70">
          One place for all your data. Use <b>Fetch</b> where it is shown (no
          file needed). For the rest, click <b>Open</b>, download the report on
          that site, and drop the file in the box below: Kuberflow works out
          what it is and imports it. Anything already imported is skipped.
        </p>
      </div>

      {canFolder && (
        <Card title="Fastest: let Kuberflow pick up your downloads">
          <p className="text-sm opacity-80">
            Connect your Downloads folder once. Then: click <b>Open</b> on a
            source below, download the report there, come back and press{" "}
            <b>Import new downloads</b>. Kuberflow finds the new file and
            imports it. Files are read in this browser only; nothing is
            uploaded.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {folder ? (
              <>
                <button
                  type="button"
                  className={btnCls}
                  onClick={() => void checkFolder()}
                  disabled={busy}
                >
                  Import new downloads
                </button>
                <span className="text-xs opacity-60">Folder: {folder}</span>
                <button
                  type="button"
                  className="text-xs underline opacity-70"
                  onClick={() => void connectFolder()}
                >
                  change
                </button>
              </>
            ) : (
              <button
                type="button"
                className={btnCls}
                onClick={() => void connectFolder()}
              >
                Connect Downloads folder
              </button>
            )}
          </div>
          {found && found.length === 0 && (
            <p className="mt-2 text-sm opacity-70">
              No new reports in the last 3 days. Download one first, then try
              again.
            </p>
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
            void addFiles([...(e.dataTransfer.files ?? [])]);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center text-sm ${
            drag
              ? "border-emerald-500 bg-emerald-500/10"
              : "border-black/15 dark:border-white/20"
          }`}
        >
          <span className="font-medium">
            {busy
              ? "Reading…"
              : "Drop files, or click to choose (you can pick many at once)"}
          </span>
          <span className="mt-1 text-xs opacity-60">
            Excel, CSV or PDF: tradebook, mutual fund report or CAS, NSDL/CDSL,
            AIS, Form 16, bank statement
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
                    {q.status === "opened" ? "✓ " : ""}
                    {q.file.name}
                    <span className="ml-2 text-xs opacity-70">
                      {q.status === "checking"
                        ? "checking…"
                        : q.status === "ready"
                          ? `→ ${LABEL[q.kind!]}`
                          : q.status === "opened"
                            ? `${LABEL[q.kind!]}, opened`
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
                          className={`${inputCls} w-36`}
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

      <Card title="Your sources">
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {SOURCES.map((s) => {
            const when = s.marks
              .map((k) => last.get(k))
              .filter(Boolean)
              .sort()
              .pop();
            const till = (s.till ?? [])
              .map((k) => cover.get(k))
              .filter(Boolean)
              .sort()
              .pop();
            const ageDays = when
              ? (now - new Date(when).getTime()) / 86_400_000
              : Infinity;
            const fresh = ageDays <= 7;
            const canFetch =
              s.fetch && (!s.fetch.needs || saved.has(s.fetch.needs));
            const fetchHref =
              s.tokenFetch && saved.has(s.tokenFetch.needs)
                ? s.tokenFetch.href
                : s.fetch?.href;
            return (
              <li
                key={s.name}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="font-medium">
                    {!when ? (
                      <span className="mr-1 opacity-40" title="Not synced yet">
                        ○
                      </span>
                    ) : fresh ? (
                      <span
                        className="mr-1 text-emerald-600"
                        title="Synced in the last 7 days"
                      >
                        ✓
                      </span>
                    ) : (
                      <span
                        className="mr-1 text-amber-600"
                        title="Older than 7 days"
                      >
                        ⚠
                      </span>
                    )}
                    {s.name}
                  </div>
                  <div className="text-xs">
                    {when ? (
                      <span
                        className={
                          fresh
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-amber-700 dark:text-amber-400"
                        }
                      >
                        Last synced {fmtDate(when)}
                        {fresh ? "" : " · needs a re-sync"}
                      </span>
                    ) : (
                      <span className="opacity-60">Not synced yet</span>
                    )}
                    {till && (
                      <span className="opacity-70">
                        {" "}
                        · data till {fmtDate(till)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs opacity-70">{s.what}</div>
                  {s.steps && (
                    <div className="text-xs opacity-70">
                      On the site: {s.steps}
                    </div>
                  )}
                  {LOGIN_SITE[s.name] && (
                    <LoginId
                      site={LOGIN_SITE[s.name]![0]}
                      name={LOGIN_SITE[s.name]![1]}
                      store={logins}
                    />
                  )}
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
                      {when ? "Re-sync" : s.fetch!.label}
                    </a>
                  )}
                  {s.open && (
                    <a
                      href={s.open.href}
                      target="_blank"
                      rel="noreferrer"
                      className={ghostBtnCls}
                    >
                      {when && !canFetch
                        ? "Re-download ↗"
                        : `${s.open.label} ↗`}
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
