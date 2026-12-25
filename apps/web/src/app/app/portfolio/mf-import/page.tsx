"use client";

import { usePendingFile } from "@/lib/pending-file";
import { findClientId, findHolder, findPans, markDuplicates, parseCasLines, parseMfReport, tradeOverlap, type CasResult } from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { db, listTrades, userId } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";
import { readTable } from "@/lib/read-table";

export default function MfImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [auto, setAuto] = useState(false);
  usePendingFile("mf", (f, pw) => {
    setFile(f);
    setPassword(pw);
    setAuto(true);
  });
  useEffect(() => {
    if (!auto || !file) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- run once for a file handed over by the Sync page
    setAuto(false);
    void read();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read() uses the file and password just set
  }, [auto, file]);
  const [result, setResult] = useState<(CasResult & { fresh: number; source: "cas" | "report" }) | null>(null);
  const isPdf = !file || /\.pdf$/i.test(file.name);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [owner, setOwner] = useState<{ pans: string[]; client: string[]; name: string | null }>({ pans: [], client: [], name: null });
  const [conflict, setConflict] = useState<"pan" | "mf" | null>(null);

  async function read() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setResult(null);
    setConflict(null);
    try {
      let lines: string[];
      let r: CasResult;
      let source: "cas" | "report" = "cas";
      if (/\.pdf$/i.test(file.name)) {
        lines = await pdfLines(file, password);
        r = parseCasLines(lines);
        if (r.txns.length === 0) {
          throw new Error("No mutual fund transactions found. Please use a detailed CAS (with transactions), not a summary statement.");
        }
      } else {
        source = "report";
        const table = await readTable(file);
        lines = table.map((row) => row.join(" "));
        const rep = parseMfReport(table);
        if (!rep.found) {
          throw new Error("Could not find Scheme/Fund name, Date and Units columns. Please download the mutual fund transaction report (Excel) from Groww or your app.");
        }
        if (rep.txns.length === 0) throw new Error("No transactions found in this file.");
        r = await withIsins(rep);
      }
      const client = source === "report" ? findClientId(lines) : null;
      const who = { pans: findPans(lines), client: client ? [client] : [], name: findHolder(lines) };
      setOwner(who);
      const uid = await userId();
      if (!(await mayBeSaved(db(), uid, "pan", { ids: who.pans }))) return setConflict("pan");
      const part = (t: { date: string; side: string }, qty: number, price: number) => ({ date: t.date, segment: "MF", side: t.side, qty, price });
      const overlap = tradeOverlap(
        r.txns.map((t) => part(t, t.units, t.nav)),
        (await listTrades()).filter((t) => t.broker === "cas").map((t) => part({ date: t.trade_date, side: t.side }, t.qty, t.price)),
      );
      if (!(await mayBeSaved(db(), uid, "mf", { ids: who.client, name: who.name, overlap }))) return setConflict("mf");
      const txns = await withDuplicates(r.txns);
      setResult({ ...r, txns, fresh: txns.filter((t) => !t.duplicate).length, source });
    } catch (e) {
      const msg = (e as Error).message;
      setError(/password/i.test(msg) ? "Wrong or missing password. For CAMS/KFintech CAS it is usually the one you set while requesting it." : msg);
    } finally {
      setBusy(false);
    }
  }

  /** Reports without an ISIN column: look the scheme names up in AMFI's list, so the funds match CAS and NAV prices. */
  async function withIsins(r: CasResult): Promise<CasResult> {
    const missing = [...new Set(r.txns.filter((t) => !t.isin).map((t) => t.scheme))];
    if (!missing.length) return r;
    const res = await fetch("/api/nav/match", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names: missing }) });
    const found = (res.ok ? await res.json() : {}) as Record<string, string>;
    const isinOf = (t: { isin: string; scheme: string }) => t.isin || found[t.scheme] || "";
    return {
      ...r,
      txns: r.txns.map((t) => ({ ...t, isin: isinOf(t) })),
      schemes: r.schemes.map((s) => ({ ...s, isin: isinOf(s) })),
    };
  }

  /** Marks transactions already saved from any import (same id, or same fund, date, side, units and NAV, rounded or not). */
  async function withDuplicates(txns: CasResult["txns"]) {
    const saved = (await listTrades()).map((t) => ({
      broker: t.broker,
      tradeId: t.broker_trade_id,
      date: t.trade_date,
      symbol: t.symbol,
      isin: t.isin,
      side: t.side,
      qty: Number(t.qty),
      price: Number(t.price),
    }));
    return markDuplicates(
      txns.map((t) => ({ ...t, symbol: t.scheme, qty: t.units, price: t.nav })),
      saved,
      "cas",
      true,
    );
  }

  async function save() {
    if (!result) return;
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      // Check again just before saving, so a second click or another tab cannot add the same units twice.
      const rows = (await withDuplicates(result.txns)).filter((t) => !t.duplicate);
      const imp = await db()
        .from("imports")
        .insert({ user_id: uid, source: result.source === "cas" ? "cas_pdf" : "mf_report", file_name: file?.name ?? "", rows_imported: rows.length, rows_skipped: result.txns.length - rows.length + result.skipped })
        .select("id")
        .single();
      if (imp.error) throw new Error(imp.error.message);
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await db()
          .from("trades")
          .upsert(
            rows.slice(i, i + 500).map((t) => ({
              user_id: uid,
              broker: "cas",
              segment: "MF",
              symbol: t.scheme.slice(0, 120) || t.isin,
              isin: t.isin || null,
              trade_date: t.date,
              side: t.side,
              qty: t.units,
              price: t.nav,
              broker_trade_id: t.tradeId,
              import_id: imp.data.id,
            })),
            { onConflict: "user_id,broker,broker_trade_id", ignoreDuplicates: true },
          );
        if (error) throw new Error(error.message);
      }
      await rememberOwner(db(), uid, "pan", { ids: owner.pans });
      await rememberOwner(db(), uid, "mf", { ids: owner.client, name: owner.name });
      setDone(`${rows.length} mutual fund transactions imported.`);
      setResult(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Mutual fund import</h1>
      <div className="text-sm opacity-80">
        <p>
          Request a <b>Detailed</b> Consolidated Account Statement (CAS) from{" "}
          <a className="underline" href="https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement" target="_blank" rel="noreferrer">
            CAMS
          </a>{" "}
          or{" "}
          <a className="underline" href="https://www.mfcentral.com" target="_blank" rel="noreferrer">
            MF Central
          </a>
          . Choose the period from your first investment till today. It arrives by email as a password-protected PDF.
        </p>
        <p className="mt-2">
          <b>Groww mutual funds:</b> on groww.in go to <b>Profile → Reports</b> (in the app: Profile → Reports) and download the <b>Mutual Funds transactions</b>{" "}
          report as Excel for the full period. Upload that .xlsx here. Fund names are matched to their ISIN automatically. Groww funds also appear in the CAS
          above, so either file works; importing both is safe because repeats are skipped.
        </p>
        <p className="mt-1">The file and password are used only inside your browser and are never uploaded or saved.</p>
      </div>
      <ErrorNote error={error} />
      {done && (
        <p className="rounded-lg bg-emerald-600/10 p-2 text-sm">
          {done}{" "}
          <Link href="/app/portfolio" className="underline">
            View portfolio
          </Link>
        </p>
      )}
      <Card>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="CAS PDF or Groww/other Excel report">
            <input
              type="file"
              accept="application/pdf,.pdf,.xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className={inputCls}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </Field>
          {isPdf ? (
            <Field label="PDF password">
              <input type="password" autoComplete="off" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          ) : (
            <div />
          )}
          <div className="flex items-end">
            <button className={btnCls} disabled={busy || !file} onClick={read}>
              {busy ? "Reading..." : "Read statement"}
            </button>
          </div>
        </div>
      </Card>
      {conflict && (
        <OwnerConflict
          key={conflict}
          source={conflict}
          onResolved={(how) => {
            setConflict(null);
            if (how === "skip") setDone("Nothing was added. The saved data is unchanged.");
            else void read();
          }}
        />
      )}
      {result && (
        <Card
          title={`${result.txns.length} transactions in ${result.schemes.length} schemes`}
          right={
            <button className={btnCls} disabled={busy || !result.fresh} onClick={save}>
              Import {result.fresh}
            </button>
          }
        >
          {result.txns.length - result.fresh > 0 && <p className="mb-2 text-xs opacity-70">{result.txns.length - result.fresh} already imported, they will be skipped.</p>}
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {result.schemes.map((s) => {
              const t = result.txns.filter((x) => (s.isin ? x.isin === s.isin : x.scheme === s.scheme));
              return (
                <li key={s.isin || s.scheme} className="flex justify-between gap-2 py-1.5">
                  <span>
                    {s.scheme} <span className="text-xs opacity-60">({s.debt ? "debt, taxed at slab" : "equity"})</span>
                    {!s.isin && <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">ISIN not found: NAV and CAS matching may not work</span>}
                  </span>
                  <span className="tabular-nums">{t.length} txns</span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
