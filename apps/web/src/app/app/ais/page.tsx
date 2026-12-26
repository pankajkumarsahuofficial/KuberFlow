"use client";

import { usePendingFile } from "@/lib/pending-file";
import { aisIncomeFromItems, parseAisLines, type AisIncome, type AisCategory, type AisResult } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { loadAisIncome, removeAisIncome, saveAisIncome, type SavedAis } from "@/lib/ais-income";
import { fyOf, today } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";
import { loadTaxData, type TaxData } from "@/lib/tax-data";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const CAT_LABEL: Record<AisCategory, string> = {
  salary: "Salary",
  dividend: "Dividend",
  interest: "Interest",
  securitiesSold: "Shares / MF sold",
  mfPurchase: "MF purchase",
  rent: "Rent",
  other: "Other",
};

const add = (rows: AisIncome[], of: (r: AisIncome) => number) => rows.reduce((n, r) => n + of(r), 0);
const headSum = (rows: AisIncome[], head: AisIncome["head"]) => add(rows, (r) => (r.head === head ? r.amount : 0));
const inWords = (rows: AisIncome[]) =>
  `savings interest ${inr(headSum(rows, "savings"))}, other interest ${inr(headSum(rows, "deposit") + headSum(rows, "refund"))}, dividend ${inr(headSum(rows, "dividend"))}, TDS on these ${inr(add(rows, (r) => r.tds))}`;

export default function AisPage() {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [auto, setAuto] = useState(false);
  usePendingFile("ais", (f, pw) => {
    setFile(f);
    setPassword(pw);
    setAuto(true);
  });
  useEffect(() => {
    if (!auto || !file) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- run once for a file handed over by the Sync page
    setAuto(false);
    void read({ preventDefault() {} } as React.FormEvent);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read() uses the file and password just set
  }, [auto, file]);
  const [ais, setAis] = useState<AisResult | null>(null);
  const [mine, setMine] = useState<TaxData | null>(null);
  /** AIS figures already used in My tax, by year. */
  const [used, setUsed] = useState<{ fy: string; saved: SavedAis }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadUsed = useCallback(async (extra?: string) => {
    const now = fyOf(today());
    const years = [...new Set([now, fyOf(`${Number(now.slice(0, 4)) - 1}-06-01`), ...(extra ? [extra] : [])])];
    const all = await Promise.all(years.map(async (fy) => ({ fy, saved: await loadAisIncome(fy) })));
    setUsed(all.flatMap(({ fy, saved }) => (saved ? [{ fy, saved }] : [])));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadUsed().catch((e) => setError((e as Error).message));
  }, [loadUsed]);

  async function change(fy: string, what: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await what();
      await loadUsed(fy);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function read(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const r = parseAisLines(await pdfLines(file, password));
      if (r.items.length === 0) throw new Error("No entries found. Please make sure this is the AIS PDF (not TIS or the JSON file).");
      setAis(r);
      if (r.fy) {
        setMine(await loadTaxData(r.fy, false));
        await loadUsed(r.fy);
      }
    } catch (err) {
      const msg = (err as Error).message;
      setError(/password/i.test(msg) ? "Wrong or missing password. It is your PAN in small letters followed by your date of birth, like abcde1234f01011990." : msg);
    } finally {
      setBusy(false);
    }
  }

  const income = ais ? aisIncomeFromItems(ais.items) : [];
  const sold = mine ? [...mine.realised, ...mine.otherRealised].reduce((n, g) => n + g.sellValue, 0) : 0;
  const rows: [string, number, number | null, string][] = ais
    ? [
        ["Salary", ais.totals.salary, mine ? mine.input.salary : null, "/app/form16"],
        ["TDS deducted", ais.tds, mine ? mine.tdsPaid + mine.dividendIncome.raw.pageTds : null, "/app/form16"],
        ["Dividend", headSum(income, "dividend"), mine ? mine.dividendIncome.own : null, "/app/dividends"],
        ["Interest", headSum(income, "savings") + headSum(income, "deposit") + headSum(income, "refund"), mine ? mine.interestIncome.raw.bank : null, "/app/money"],
        ["Shares / MF sold (sale value)", ais.totals.securitiesSold, mine ? sold : null, "/app/portfolio/import"],
      ]
    : [];
  const off = (a: number, b: number | null) => b !== null && Math.abs(a - b) > Math.max(100, Math.abs(a) * 0.01);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">AIS check</h1>
      <p className="text-sm opacity-70">
        Your Annual Information Statement (AIS) shows what employers, banks, brokers and companies reported to the Income Tax Department. Upload
        the AIS PDF and KuberFloww compares it with your figures, so you can fix gaps before filing your ITR.
      </p>
      <Card title="How to get the AIS PDF">
        <ol className="list-decimal pl-5 text-sm opacity-80">
          <li>
            Log in at{" "}
            <a className="underline" href="https://www.incometax.gov.in" target="_blank" rel="noreferrer">
              incometax.gov.in
            </a>{" "}
            and open <b>Annual Information Statement (AIS)</b> from the menu.
          </li>
          <li>Choose the financial year, open the AIS tile and download the <b>PDF</b>.</li>
          <li>The password is your PAN in small letters followed by your date of birth (DDMMYYYY), like abcde1234f01011990.</li>
        </ol>
        <p className="mt-2 text-xs opacity-60">The PDF and password stay inside your browser. Only if you tap Use in My tax are the interest, dividend and TDS amounts saved, with the payer names.</p>
      </Card>
      <ErrorNote error={error} />

      <Card title="Upload">
        <form onSubmit={read} className="grid gap-3 sm:grid-cols-3">
          <Field label="AIS PDF">
            <input type="file" accept="application/pdf" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="PDF password">
            <input type="password" autoComplete="off" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex items-end">
            <button className={btnCls} disabled={!file || busy}>
              {busy ? "Reading..." : "Read AIS"}
            </button>
          </div>
        </form>
      </Card>

      {ais?.fy && income.length > 0 && (
        <Card
          title={`Use in My tax (FY ${ais.fy})`}
          right={
            <button className={btnCls} disabled={busy} onClick={() => void change(ais.fy!, () => saveAisIncome(ais.fy!, income, file?.name ?? "AIS PDF"))}>
              Use in My tax
            </button>
          }
        >
          <p className="text-sm opacity-80">This AIS has {inWords(income)}.</p>
          <p className="mt-1 text-xs opacity-60">
            Only what is missing from your own entries is added. For each bank or company the larger of the two totals counts, so the same money is never added twice. Using a newer AIS
            replaces the older one.
          </p>
        </Card>
      )}

      {used.length > 0 && (
        <Card title="In use in My tax">
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {used.map(({ fy, saved }) => (
              <li key={fy} className="py-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1">
                    <b>FY {fy}</b>: {inWords(saved.rows)}.
                    <span className="block text-xs opacity-60">
                      From {saved.file}, saved on {new Date(saved.savedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.
                    </span>
                  </p>
                  <button className={ghostBtnCls} disabled={busy} onClick={() => void change(fy, () => removeAisIncome(fy))}>
                    Stop using
                  </button>
                </div>
                {saved.rows.length > 0 && (
                  <details className="mt-1 text-xs opacity-80">
                    <summary className="cursor-pointer">Who reported it</summary>
                    <ul>
                      {saved.rows.map((r) => (
                        <li key={`${r.head}|${r.source}`} className="flex justify-between gap-2">
                          <span>
                            {r.source} ({r.head === "dividend" ? "dividend" : r.head === "savings" ? "savings interest" : "other interest"})
                          </span>
                          <span className="tabular-nums">
                            {inr(r.amount)}
                            {r.tds > 0 && ` (TDS ${inr(r.tds)})`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs opacity-60">Bank interest is matched by bank name. Name your account in Accounts after its bank, for example &quot;SBI&quot;, for a sure match.</p>
        </Card>
      )}

      {ais && (
        <Card title={`AIS vs KuberFloww${ais.fy ? ` (FY ${ais.fy})` : ""}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs opacity-60">
                <th className="py-1">Item</th>
                <th className="text-right">In AIS</th>
                <th className="text-right">In KuberFloww</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, a, b, href]) => (
                <tr key={label} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1.5">{label}</td>
                  <td className="text-right tabular-nums">{inr(a)}</td>
                  <td className="text-right tabular-nums">{b === null ? "–" : inr(b)}</td>
                  <td className="pl-2 text-right text-xs">
                    {off(a, b) ? (
                      <Link href={href} className="text-amber-700 underline">
                        Differs, check
                      </Link>
                    ) : b !== null ? (
                      <span className="text-emerald-700 dark:text-emerald-400">Matches</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!ais.fy && <p className="mt-2 text-xs opacity-60">Could not find the year in the PDF, so only the AIS side is shown.</p>}
          <p className="mt-2 text-xs opacity-60">
            Small gaps are normal (rounding, a bank reporting late). If AIS has wrong data, give feedback on the AIS page of the income tax portal.
            TDS is read from the detail rows and may be missing if your AIS shows only a summary.
          </p>
        </Card>
      )}

      {ais && (
        <Card title={`All AIS entries (${ais.items.length})`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs opacity-60">
                <th className="py-1">Code</th>
                <th>Description</th>
                <th>Reported by</th>
                <th>Type</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {ais.items.map((it, n) => (
                <tr key={n} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1.5 font-mono text-xs">{it.code}</td>
                  <td>{it.description}</td>
                  <td className="text-xs opacity-70">{it.source}</td>
                  <td className="text-xs">{CAT_LABEL[it.category]}</td>
                  <td className="text-right tabular-nums">{inr(it.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
