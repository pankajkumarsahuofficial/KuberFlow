"use client";

import { PROBLEMS, type Check, type CheckGroup, type CheckStatus } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, ErrorNote, inputCls } from "@/components/ui";
import { checkYears, loadChecks } from "@/lib/checks-data";
import { fyOf, today } from "@/lib/db";
import { useCanUseRecords } from "@/lib/support";

const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;

const GROUPS: [CheckGroup, string][] = [
  ["salary", "Salary"],
  ["house", "House property"],
  ["business", "Business, F&O and intraday"],
  ["cg", "Capital gains"],
  ["other", "Interest, dividends and other income"],
  ["tds", "Tax already deducted (TDS)"],
  ["fetch", "Data coming in"],
];

const red = "bg-red-600/10 text-red-800 dark:text-red-300";
const amber = "bg-amber-500/15 text-amber-800 dark:text-amber-300";
const green = "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300";
const grey = "bg-black/5 dark:bg-white/10";
const STATUS: Record<CheckStatus, [string, string]> = {
  missing: ["Something is missing", red],
  differs: ["Differs", red],
  repeated: ["Saved twice?", red],
  stale: ["Old or incomplete", red],
  open: ["Check yourself", amber],
  waiting: ["Other source is behind", amber],
  ok: ["Matches", green],
  none: ["Nothing found", grey],
};
/** For checks of the data itself there is no second amount, so "Matches" would say too much. */
const label = (c: Check) => (c.group === "fetch" && c.status === "ok" ? "No problem found" : STATUS[c.status][0]);

function Row({ c }: { c: Check }) {
  return (
    <li id={c.id} className="flex scroll-mt-4 flex-col gap-1 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h3 className="font-medium">{c.title}</h3>
        <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[c.status][1]}`}>{label(c)}</span>
      </div>
      {c.mine !== null && (c.sources.length > 0 || c.mine !== 0) && (
        <dl className="flex flex-wrap gap-x-6 gap-y-1">
          <div>
            <dt className="text-xs opacity-70">KuberFloww</dt>
            <dd className="tabular-nums">{inr(c.mine)}</dd>
          </div>
          {c.sources.map((s) => (
            <div key={s.name}>
              <dt className="text-xs opacity-70">{s.name}</dt>
              <dd className="tabular-nums">
                {inr(s.amount)}
                {s.mine !== undefined && Math.round(s.mine) !== Math.round(c.mine!) && <span className="opacity-70"> (yours for the same part: {inr(s.mine)})</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {c.note && <p className="opacity-80">{c.note}</p>}
      {c.details.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs underline">Show {c.details.length}</summary>
          <ul className="mt-1 max-h-60 list-disc overflow-y-auto pl-5 text-xs opacity-80">
            {c.details.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </details>
      )}
      {(PROBLEMS.includes(c.status) || c.status === "open") && (
        <Link href={c.href} className="self-start text-xs underline">
          Open the page to fix or check this
        </Link>
      )}
    </li>
  );
}

export default function ChecksPage() {
  const allowed = useCanUseRecords();
  const [years, setYears] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<{ fy: string; checks: Check[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // This year is always the first choice, so its checks need not wait for the list of years.
  const fy = picked ?? fyOf(today());

  useEffect(() => {
    if (allowed === null) return;
    checkYears(allowed).then(setYears, (e) => setError((e as Error).message));
  }, [allowed]);

  useEffect(() => {
    if (!fy || allowed === null) return;
    let live = true;
    loadChecks(fy, allowed).then(
      (checks) => {
        if (!live) return;
        setError(null);
        setResult({ fy, checks });
      },
      (e) => live && setError((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, [fy, allowed]);

  // Figures of the year chosen before are never shown under the new year.
  const checks = result && result.fy === fy ? result.checks : null;
  const bad = checks?.filter((c) => PROBLEMS.includes(c.status)) ?? [];
  const count = (...s: CheckStatus[]) => checks?.filter((c) => s.includes(c.status)).length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Double check</h1>
          <p className="text-sm opacity-70">Every income head and every data source, compared with a second source. Nothing is changed here.</p>
        </div>
        {fy && (
          <label className="flex items-center gap-2 text-sm">
            Year
            <select className={inputCls} value={fy} onChange={(e) => setPicked(e.target.value)}>
              {(years.length ? years : [fy]).map((y) => (
                <option key={y} value={y}>
                  FY {y}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <ErrorNote error={error} />
      {!checks && !error && (
        <p role="status" className="text-sm opacity-70">
          Reading your entries and stored files…
        </p>
      )}

      {checks && (
        <Card title={bad.length ? `${bad.length} to fix` : "Nothing to fix"}>
          <p className="text-sm opacity-80">
            {count("ok")} matched or without a problem, {count("open")} to check yourself, {count("waiting")} where the other source is behind.
          </p>
          {bad.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm">
              {bad.map((c) => (
                <li key={c.id}>
                  <a href={`#${c.id}`} className="underline">
                    {c.title}
                  </a>
                  : {STATUS[c.status][0].toLowerCase()}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {checks &&
        GROUPS.map(([g, title]) => {
          const list = checks.filter((c) => c.group === g);
          return list.length ? (
            <Card key={g} title={title}>
              <ul className="-my-3 divide-y divide-black/5 dark:divide-white/10">
                {list.map((c) => (
                  <Row key={c.id} c={c} />
                ))}
              </ul>
            </Card>
          ) : null;
        })}

      {checks && (
        <p className="text-xs opacity-70">
          Gains are compared before charges. A match means that two sources agree, not that no other income exists. 26AS lists only amounts that went through a TDS return, and AIS is final only after mid-June.
        </p>
      )}
    </div>
  );
}
