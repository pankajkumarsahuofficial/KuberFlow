"use client";

import { usePendingFile } from "@/lib/pending-file";
import { findClientId, findHolder, findPans, markDuplicates, parseCasLines, parseMfReport, tradeOverlap, type CasResult } from "@kuberflow/core";
import { useEffect, useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { NoFile, Saved } from "@/components/import-step";
import { Card, ErrorNote, btnCls } from "@/components/ui";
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- run once for a file handed over by the Data page
    setAuto(false);
    void read();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read() uses the file and password just set
  }, [auto, file]);
  const [result, setResult] = useState<(CasResult & { fresh: number; source: "cas" | "report" }) | null>(null);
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
      <h1 className="text-2xl font-semibold">Check mutual fund transactions</h1>
      <p className="text-sm opacity-70">
        Check the funds, then save. A CAS and an app&apos;s own report can both be brought in: repeats are skipped. The file and its password are used only inside your browser.
      </p>
      <ErrorNote error={error} />
      {done && <Saved text={done} href="/app/portfolio" link="View portfolio" />}
      {!file && <NoFile what="mutual fund transactions" help="cas" />}
      {busy && !result && <p role="status" className="text-sm opacity-70">Reading {file?.name}…</p>}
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
