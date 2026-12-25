"use client";

import { ALL_YEARS, findPans, missingRecords, recordFileName, recordYear, type RecordKind, type YearFigure } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import LoginId, { useLoginIds } from "@/components/login-id";
import UpstoxPnl from "@/components/upstox-pnl";
import { Card, ErrorNote, btnCls, ghostBtnCls } from "@/components/ui";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { db, fyOf, today, userId } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";
import { useCanUseRecords } from "@/lib/support";
import {
  deleteRecord,
  expandPicked,
  listRecords,
  listSyncKeys,
  loadSummary,
  recordHref,
  saveRecord,
  turnOffSync,
  type PickedFile,
  type RecordFile,
  type SyncKey,
} from "@/lib/tax-records";

const FIRST_YEAR = 2013;
const LINK = "underline";

const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const ayOf = (fy: string) => {
  const y = Number(fy.slice(0, 4)) + 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
};
const title = (name: string) => name.replace(/\.[^.]+$/, "").replace(/_/g, " ");
const ext = (name: string) => (name.includes(".") ? name.split(".").pop()!.toUpperCase() : "FILE");

/** FY 2013-14 up to this year, newest first, plus any other year that has files. */
function yearList(files: RecordFile[]) {
  const years = new Set(files.map((f) => f.fy).filter((y) => y !== ALL_YEARS));
  for (let y = FIRST_YEAR; y <= Number(fyOf(today()).slice(0, 4)); y++) years.add(`${y}-${String((y + 1) % 100).padStart(2, "0")}`);
  return [...years].sort().reverse();
}

/** Where each missing document comes from. KuberFloww only opens the site's own page and never asks for its password or OTP. */
const SOURCES: { id: RecordKind["source"]; name: string; how: string; href?: string }[] = [
  {
    id: "incometax",
    name: "Income tax portal",
    how: "Log in with PAN, password and OTP. ITR, ITR-V and 143(1): e-File → Income Tax Returns → View Filed Returns. AIS and 26AS are in the menu too.",
    href: "https://eportal.incometax.gov.in/iec/foservices/#/login",
  },
  {
    id: "ekosh",
    name: "CG e-Kosh",
    how: "Employee Corner → Yearly Salary / Deduction report → pick the year → save.",
    href: "https://ekoshonline.cg.gov.in/employeecorner/Reports/RptYearlySalDeduction.aspx",
  },
  { id: "upstox", name: "Upstox", how: "Log in on Upstox's own page and approve. The tax P&L of every year Upstox has is then saved here by itself.", href: "/api/upstox/connect" },
  { id: "groww", name: "Groww", how: "Reports → capital gains and P&L → pick the year → download.", href: "https://groww.in/user/profile/report" },
  {
    id: "axisdirect",
    name: "Axis Direct",
    how: "Log in → Portfolio → capital gain/loss statement for the year. If the account is closed, ask helpdesk@axisdirect.in for the yearly statement.",
    href: "https://simplehai.axisdirect.in/",
  },
  { id: "employer", name: "Employer", how: "Ask your office (DDO) for Form 16 of these years." },
  { id: "bank", name: "Banks", how: "Net banking → interest certificate for the year." },
];

const HEADLINE: [string, RegExp][] = [
  ["Total income", /^total income$/i],
  ["Tax", /^kul tax/i],
  ["Tax already paid", /^tds \+/i],
  ["To pay (+) / refund (−)", /^tax baaki/i],
];
/** The workbook marks years that are not filled in yet; their zeros are not real figures. */
const isEmptyYear = (lines?: YearFigure[]) => !lines?.length || lines.some((l) => /^status$/i.test(l.label) && l.value === "Data baaki");
const headline = (lines: YearFigure[] | undefined, re: RegExp) => {
  const v = isEmptyYear(lines) ? undefined : lines!.find((l) => re.test(l.label))?.value;
  return typeof v === "number" ? inr(v) : "—";
};

function FileRow({ f, onDelete, busy }: { f: RecordFile; onDelete: (f: RecordFile) => void; busy: boolean }) {
  const viewable = /\.(pdf|png|jpe?g)$/i.test(f.name);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-black/5 py-2 text-sm dark:border-white/10">
      <span className="min-w-0 break-words">
        {title(f.name)}{" "}
        <span className="text-xs whitespace-nowrap opacity-60">
          {ext(f.name)}, {size(f.size)}
        </span>
      </span>
      <span className="flex gap-4">
        {viewable && (
          <a href={recordHref(f)} target="_blank" rel="noreferrer" className={LINK} aria-label={`Open ${title(f.name)}`}>
            Open
          </a>
        )}
        <a href={recordHref(f, true)} className={LINK} aria-label={`Download ${title(f.name)}`}>
          Download
        </a>
        <button type="button" disabled={busy} onClick={() => onDelete(f)} className="text-red-700 underline disabled:opacity-50 dark:text-red-400" aria-label={`Delete ${title(f.name)}`}>
          Delete
        </button>
      </span>
    </li>
  );
}

export default function RecordsPage() {
  const allowed = useCanUseRecords();
  const logins = useLoginIds();
  const [conflict, setConflict] = useState(false);
  const [files, setFiles] = useState<RecordFile[] | null>(null);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof loadSummary>>>(null);
  const [syncKeys, setSyncKeys] = useState<SyncKey[]>([]);
  const [unsorted, setUnsorted] = useState<(PickedFile & { fy: string })[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const list = await listRecords();
    setFiles(list);
    setSyncKeys(await listSyncKeys());
    setSummary(await loadSummary(list));
  }, []);

  useEffect(() => {
    if (!allowed) return;
    void (async () => {
      await load();
    })().catch((e) => setError((e as Error).message));
  }, [allowed, load]);

  /** PANs in a PDF. Empty when it cannot be read here (scanned, password protected or another kind of file). */
  async function pansIn(file: PickedFile): Promise<string[]> {
    if (!/\.pdf$/i.test(file.path)) return [];
    try {
      return findPans(await pdfLines(new File([file.data], recordFileName(file.path))));
    } catch {
      return [];
    }
  }

  async function save(items: { fy: string; file: PickedFile }[]) {
    const failed: string[] = [];
    setConflict(false);
    const uid = await userId();
    for (const [i, { fy, file }] of items.entries()) {
      setProgress(`Saving ${i + 1} of ${items.length}…`);
      try {
        const ids = await pansIn(file);
        if (ids.length && !(await mayBeSaved(db(), uid, "pan", { ids }))) {
          setConflict(true);
          throw new Error("another person's PAN");
        }
        await saveRecord(fy, file);
        await rememberOwner(db(), uid, "pan", { ids });
      } catch (e) {
        failed.push(`${file.path}: ${(e as Error).message}`);
      }
    }
    if (items.length) setMessage(`${items.length - failed.length} of ${items.length} file(s) saved.`);
    if (failed.length) setError(`Not saved: ${failed.join("; ")}`);
    await load();
  }

  async function run(work: () => Promise<void>) {
    setError(null);
    setMessage(null);
    setProgress("Working…");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  }

  const pick = (picked: File[]) =>
    run(async () => {
      const all = (await expandPicked(picked)).map((file) => ({ file, fy: recordYear(file.path) }));
      setUnsorted(all.filter((x) => !x.fy).map((x) => ({ ...x.file, fy: "" })));
      // Two files that would land on the same name would silently replace each other, so the later one is kept apart.
      const seen = new Set<string>();
      const clash: string[] = [];
      const ready = all.flatMap(({ file, fy }) => {
        if (!fy) return [];
        const key = `${fy}/${recordFileName(file.path)}`;
        if (seen.has(key)) {
          clash.push(file.path);
          return [];
        }
        seen.add(key);
        return [{ fy, file }];
      });
      await save(ready);
      if (clash.length) setError(`Same name and year as another file you picked, so not saved: ${clash.join(", ")}. Rename and add again.`);
    });

  const remove = (f: RecordFile) => {
    if (!window.confirm(`Delete ${title(f.name)} (${f.fy === ALL_YEARS ? "all years" : `FY ${f.fy}`})? This cannot be undone.`)) return;
    void run(async () => {
      await deleteRecord(f);
      setMessage("File deleted.");
      await load();
    });
  };

  if (allowed === null) return <p className="text-sm opacity-60">Loading…</p>;
  if (!allowed) return <p className="text-sm opacity-80">Tax records is not available for this login yet.</p>;

  const busy = progress !== null;
  const years = yearList(files ?? []);
  const thisYear = fyOf(today());
  const missing = new Map(
    years
      .filter((fy) => fy < thisYear)
      .map((fy) => [fy, missingRecords(fy, (files ?? []).filter((f) => f.fy === fy).map((f) => f.name), summary?.notNeeded[fy])]),
  );
  /** For one source: document -> years in which it is missing. */
  const needed = (source: RecordKind["source"]) => {
    const out = new Map<string, string[]>();
    for (const [fy, kinds] of missing) for (const k of kinds) if (k.source === source) out.set(k.label, [...(out.get(k.label) ?? []), fy]);
    return [...out];
  };
  const lastSync = syncKeys.map((k) => k.last_used_at ?? "").sort().pop();
  const shared = (files ?? []).filter((f) => f.fy === ALL_YEARS);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Tax records</h1>
        <p className="text-sm opacity-70">
          Your ITRs, Form 16, AIS, 26AS and other tax papers, by financial year. Only your login can open them.
        </p>
      </div>
      <ErrorNote error={error} />
      {conflict && (
        <OwnerConflict
          source="pan"
          onResolved={(how) => {
            setConflict(false);
            setError(null);
            setMessage(how === "cleared" ? "Saved data cleared. Add the files again. Files already in Tax Records are not touched; delete those here if they are not yours." : "The other person's files were not added.");
          }}
        />
      )}
      {(progress || message) && (
        <p role="status" className="rounded-lg bg-emerald-700/10 p-2 text-sm">
          {progress ?? message}
        </p>
      )}

      <Card title="Add files">
        <p className="mb-3 text-sm opacity-80">
          Pick one or more files, or a ZIP with a folder for each year (like &quot;FY 2024-25&quot;). The year is read from the folder or file name. A file
          with the same name in the same year is replaced.
        </p>
        <input
          type="file"
          multiple
          aria-label="Add tax files"
          disabled={busy}
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            e.target.value = "";
            if (picked.length) void pick(picked);
          }}
          className="text-sm"
        />
        {unsorted.length > 0 && (
          <div className="mt-4">
            <p className="text-sm">Choose the year for these files:</p>
            <ul>
              {unsorted.map((u, i) => (
                <li key={`${u.path}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm">
                  <span className="min-w-0 break-words">{u.path}</span>
                  <select
                    aria-label={`Year for ${u.path}`}
                    value={u.fy}
                    onChange={(e) => setUnsorted(unsorted.map((x, j) => (j === i ? { ...x, fy: e.target.value } : x)))}
                    className="rounded-lg border border-black/15 bg-background px-2 py-1 dark:border-white/20"
                  >
                    <option value="">Choose year</option>
                    <option value={ALL_YEARS}>All years</option>
                    {years.map((y) => (
                      <option key={y} value={y}>
                        FY {y}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className={btnCls}
                disabled={busy || unsorted.some((u) => !u.fy)}
                onClick={() =>
                  void run(async () => {
                    const items = unsorted.map((u) => ({ fy: u.fy, file: u }));
                    const keys = items.map((x) => `${x.fy}/${recordFileName(x.file.path)}`);
                    if (new Set(keys).size < keys.length) throw new Error("Two of these files have the same name and year. Rename one and add it again.");
                    await save(items);
                    setUnsorted([]);
                  })
                }
              >
                Save these files
              </button>
              <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => setUnsorted([])}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </Card>

      {syncKeys.length > 0 && (
        <Card title="Auto sync is on">
          <p className="mb-3 text-sm opacity-80">
            Claude can add new tax files here for you. If a document changes, both copies are kept; only the summary workbook is replaced. It cannot open or delete the files on this page. The same file is never added twice.{" "}
            {lastSync ? `Last sync: ${new Date(lastSync).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.` : "No sync yet."}
          </p>
          <button
            type="button"
            className={ghostBtnCls}
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Turn off auto sync? Your files stay here, but new ones will not be added by themselves.")) return;
              void run(async () => {
                await turnOffSync();
                setMessage("Auto sync is off.");
                await load();
              });
            }}
          >
            Turn off auto sync
          </button>
        </Card>
      )}

      {!files && !error && <p className="text-sm opacity-60">Loading your files…</p>}

      {files && (
        <Card title="All years at a glance">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1 pr-3">Year</th>
                  {HEADLINE.map(([label]) => (
                    <th key={label} className="px-2 text-right">
                      {label}
                    </th>
                  ))}
                  <th className="pl-2 text-right">Files</th>
                </tr>
              </thead>
              <tbody>
                {years.map((fy) => (
                  <tr key={fy} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <a
                        href={`#fy-${fy}`}
                        className="font-medium underline"
                        onClick={() => document.getElementById(`fy-${fy}`)?.setAttribute("open", "")}
                      >
                        FY {fy}
                      </a>
                    </td>
                    {HEADLINE.map(([label, re]) => (
                      <td key={label} className="px-2 text-right whitespace-nowrap">
                        {headline(summary?.figures[fy], re)}
                      </td>
                    ))}
                    <td className="pl-2 text-right">{files.filter((f) => f.fy === fy).length || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs opacity-70">
            {summary
              ? `Figures are from ${title(summary.source.name)}. They are your working figures, not a filed return.`
              : "Add your FY-wise summary workbook to see income and tax here."}
          </p>
        </Card>
      )}

      {files && [...missing.values()].some((m) => m.length > 0) && (
        <Card title="Still missing: where to log in">
          <p className="text-sm opacity-80">
            Open the official site, log in there and download the file, then add it above. You can save your login ID here;
            KuberFloww never asks for or saves these passwords or OTPs. Broker trades are synced on{" "}
            <Link href="/app/sync" className="underline">
              Sync everything
            </Link>
            .
          </p>
          <ul className="mt-2 divide-y divide-black/5 dark:divide-white/10">
            {SOURCES.map((s) => ({ s, docs: needed(s.id) }))
              .filter(({ docs }) => docs.length > 0)
              .map(({ s, docs }) => (
                <li key={s.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="font-medium">{s.name}</h3>
                    {docs.map(([label, fys]) => (
                      <p key={label}>
                        {label}: <span className="opacity-80">FY {[...fys].sort().join(", ")}</span>
                      </p>
                    ))}
                    <p className="mt-1 text-xs opacity-70">{s.how}</p>
                    {s.id !== "employer" && s.id !== "bank" && <LoginId site={s.id} name={s.name} store={logins} />}
                  </div>
                  {s.href && (
                    <a href={s.href} target="_blank" rel="noreferrer" className={`${ghostBtnCls} shrink-0 self-start`}>
                      Log in to {s.name} ↗
                    </a>
                  )}
                </li>
              ))}
          </ul>
        </Card>
      )}

      {files && <UpstoxPnl files={files} />}

      {files &&
        years.map((fy) => {
          const mine = files.filter((f) => f.fy === fy);
          const lines = isEmptyYear(summary?.figures[fy]) ? [] : summary!.figures[fy]!;
          const todo = summary?.todo[fy] ?? [];
          return (
            <details key={fy} id={`fy-${fy}`} className="scroll-mt-4 rounded-xl border border-black/10 p-4 dark:border-white/15">
              <summary className="cursor-pointer">
                <span className="font-semibold">FY {fy}</span>{" "}
                <span className="text-sm opacity-70">
                  (AY {ayOf(fy)}) · {mine.length ? `${mine.length} file${mine.length > 1 ? "s" : ""}` : "no files yet"}
                  {todo.length > 0 && ` · ${todo.length} to check`}
                </span>
              </summary>
              {mine.length > 0 && (
                <ul className="mt-3">
                  {mine.map((f) => (
                    <FileRow key={f.name} f={f} onDelete={remove} busy={busy} />
                  ))}
                </ul>
              )}
              {todo.length > 0 && (
                <div className="mt-4 text-sm">
                  <h3 className="font-medium">To check or find</h3>
                  <ul className="mt-1 list-disc pl-5">
                    {todo.map((t) => (
                      <li key={t.what} className="mt-1">
                        {t.what}
                        {t.action && <span className="block opacity-70">{t.action}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {lines.length > 0 && (
                <table className="mt-4 w-full text-sm">
                  <tbody>
                    {lines.map((l, i) =>
                      l.value === null ? (
                        <tr key={i}>
                          <th colSpan={2} className="pt-3 pb-1 text-left text-xs font-semibold opacity-60">
                            {l.label}
                          </th>
                        </tr>
                      ) : (
                        <tr key={i} className="border-t border-black/5 dark:border-white/10">
                          <td className="py-1 pr-3">{l.label}</td>
                          <td className="text-right whitespace-nowrap">{typeof l.value === "number" ? inr(l.value) : l.value}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              )}
            </details>
          );
        })}

      {shared.length > 0 && (
        <Card title="Files for all years">
          <ul>
            {shared.map((f) => (
              <FileRow key={f.name} f={f} onDelete={remove} busy={busy} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
