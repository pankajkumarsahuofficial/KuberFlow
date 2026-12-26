"use client";

import { aisCategory, RECORD_KINDS } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import LoginId, { useLoginIds } from "@/components/login-id";
import { Card, ErrorNote, ghostBtnCls } from "@/components/ui";
import { fyOf, today } from "@/lib/db";
import { latestPortalAis } from "@/lib/portal-import";
import type { LoginSite } from "@/lib/saved-data";
import { useCanUseRecords } from "@/lib/support";
import { loadTaxData, type TaxData } from "@/lib/tax-data";
import { listRecords, listSyncKeys, type RecordFile } from "@/lib/tax-records";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const nice = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const PORTALS: { name: string; site: LoginSite; kinds: string[]; gives: string; when: string; href: string }[] = [
  {
    name: "CG e-Kosh",
    site: "ekosh",
    kinds: ["salary"],
    gives: "Salary, GPF and income tax cut, month by month. New months become payslips by themselves.",
    when: "Every month",
    href: "https://ekoshonline.cg.gov.in/employeecorner/",
  },
  {
    name: "AIS and TIS",
    site: "incometax",
    kinds: ["ais"],
    gives: "Salary, interest, dividend and fund sales that others reported to the tax department.",
    when: "February, June, August and November, after each quarter's TDS is reported",
    href: "https://eportal.incometax.gov.in/iec/foservices/#/login",
  },
  {
    name: "26AS (TRACES)",
    site: "incometax",
    kinds: ["26as"],
    gives: "Tax deducted and deposited in your PAN. Opens from the income tax portal, with the same login.",
    when: "With AIS",
    href: "https://eportal.incometax.gov.in/iec/foservices/#/login",
  },
  {
    name: "Income tax returns",
    site: "incometax",
    kinds: ["itr", "ack", "intimation"],
    gives: "Filed ITR, acknowledgement and the 143(1) order.",
    when: "With AIS, when there is a new one",
    href: "https://eportal.incometax.gov.in/iec/foservices/#/login",
  },
];

export default function PortalsPage() {
  const allowed = useCanUseRecords();
  const logins = useLoginIds();
  const fy = fyOf(today());
  const [files, setFiles] = useState<RecordFile[] | null>(null);
  const [auto, setAuto] = useState(false);
  const [ais, setAis] = useState<Awaited<ReturnType<typeof latestPortalAis>>>(null);
  const [mine, setMine] = useState<TaxData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    void (async () => {
      const [list, keys, data] = await Promise.all([listRecords(), listSyncKeys(), loadTaxData(fy, false)]);
      setAis(await latestPortalAis(list, fy));
      setFiles(list);
      setAuto(keys.length > 0);
      setMine(data);
    })().catch((e) => setError((e as Error).message));
  }, [allowed, fy]);

  if (allowed === null) return <p className="text-sm opacity-60">Loading…</p>;
  if (!allowed) return <p className="text-sm opacity-80">Portal data is not available for this login yet.</p>;

  const newest = (kinds: string[]) => {
    const match = RECORD_KINDS.filter((k) => kinds.includes(k.id));
    return (files ?? []).filter((f) => match.some((k) => k.file.test(f.name))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  };
  const pay = ais?.ais.salary;
  // The AIS runs months behind, so it is compared with as many payslips as it has payments.
  const slips = pay && mine ? mine.payslips.slice(0, pay.payments) : [];
  const compare: [string, number, number | null][] = pay
    ? [
        [`Salary, ${pay.payments} payment(s)`, pay.total, slips.length === pay.payments ? slips.reduce((n, s) => n + s.gross, 0) : null],
        ["TDS on that salary", pay.tds, slips.length === pay.payments ? slips.reduce((n, s) => n + s.tds, 0) : null],
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Portal data</h1>
        <p className="text-sm opacity-70">What came from the government portals, and when. You only log in there; passwords and OTPs are never saved.</p>
      </div>
      <ErrorNote error={error} />

      {auto && (
        <Card title="How it updates">
          <p className="text-sm opacity-80">
            On the 10th of each month Claude opens the login page in your Chrome and messages you. Log in, reply &quot;ho gaya&quot;, and Claude reads the new figures and sends them here.
          </p>
        </Card>
      )}

      <Card title="Portals">
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {PORTALS.map((p, i) => {
            const last = newest(p.kinds);
            return (
              <li key={p.name} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="font-medium">{p.name}</h3>
                  <p className="opacity-80">{p.gives}</p>
                  <p className="mt-1 text-xs opacity-70">
                    {files ? (last ? `Last file: ${nice(last.updatedAt)} (FY ${last.fy}).` : "Nothing received yet.") : "Loading…"} Checked: {p.when}.
                  </p>
                  {PORTALS.findIndex((q) => q.site === p.site) === i && <LoginId site={p.site} name={p.site === "incometax" ? "Income tax portal" : p.name} store={logins} />}
                </div>
                <a href={p.href} target="_blank" rel="noreferrer" className={`${ghostBtnCls} shrink-0 self-start`} aria-label={`Open ${p.name}`}>
                  Open ↗
                </a>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs opacity-70">
          All files are in{" "}
          <Link href="/app/records" className="underline">
            Tax records
          </Link>
          .
        </p>
      </Card>

      {ais && (
        <Card title={`What the tax department has (FY ${fy})`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1">Item</th>
                  <th className="text-right">In AIS</th>
                  <th className="text-right">In KuberFloww</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {compare.map(([label, a, b]) => (
                  <tr key={label} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1.5">{label}</td>
                    <td className="text-right tabular-nums">{inr(a)}</td>
                    <td className="text-right tabular-nums">{b === null ? "–" : inr(b)}</td>
                    <td className="pl-2 text-right text-xs">
                      {b === null ? null : Math.abs(a - b) <= 1 ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Matches</span>
                      ) : (
                        <Link href="/app/salary" className="text-amber-700 underline dark:text-amber-400">
                          Differs, check
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
                {ais.ais.rows
                  .filter((r) => !/^salary\b/i.test(r.what))
                  .map((r, i) => (
                    <tr key={i} className="border-t border-black/5 dark:border-white/10">
                      <td className="py-1.5">
                        {r.what} <span className="block text-xs opacity-70">{r.source}</span>
                      </td>
                      <td className="text-right tabular-nums">{inr(r.amount)}</td>
                      <td className="text-right">–</td>
                      <td className="pl-2 text-right text-xs">
                        {r.amount > 0 && mine?.ais && ["interest", "dividend"].includes(aisCategory("", r.what)) && (
                          <Link href="/app/tax" className="underline">
                            Used in My tax
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs opacity-70">
            Read from the portal on {nice(ais.file.updatedAt)}.{pay?.lastDate && ` The last salary payment in it is ${pay.lastDate}.`} Employers and banks report months later, so the newest entries are not there yet.
          </p>
        </Card>
      )}
    </div>
  );
}
