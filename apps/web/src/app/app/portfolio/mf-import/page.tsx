"use client";

import { markDuplicates, parseCasLines, type CasResult } from "@kuberflow/core";
import Link from "next/link";
import { useState } from "react";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { db, listTrades, userId } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";

export default function MfImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<(CasResult & { fresh: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function read() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setResult(null);
    try {
      const r = parseCasLines(await pdfLines(file, password));
      if (r.txns.length === 0) {
        throw new Error("No mutual fund transactions found. Please use a detailed CAS (with transactions), not a summary statement.");
      }
      const txns = await withDuplicates(r.txns);
      setResult({ ...r, txns, fresh: txns.filter((t) => !t.duplicate).length });
    } catch (e) {
      const msg = (e as Error).message;
      setError(/password/i.test(msg) ? "Wrong or missing password. For CAMS/KFintech CAS it is usually the one you set while requesting it." : msg);
    } finally {
      setBusy(false);
    }
  }

  /** Marks transactions already saved from any import (same id, or same fund, date, side, units and NAV). */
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
        .insert({ user_id: uid, source: "cas_pdf", file_name: file?.name ?? "", rows_imported: rows.length, rows_skipped: result.txns.length - rows.length + result.skipped })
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
              isin: t.isin,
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
      <h1 className="text-2xl font-semibold">Mutual fund import (CAS)</h1>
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
        <p className="mt-1">The PDF and password are used only inside your browser and are never uploaded or saved.</p>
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
          <Field label="CAS PDF">
            <input type="file" accept="application/pdf,.pdf" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="PDF password">
            <input type="password" autoComplete="off" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex items-end">
            <button className={btnCls} disabled={busy || !file} onClick={read}>
              {busy ? "Reading..." : "Read statement"}
            </button>
          </div>
        </div>
      </Card>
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
              const t = result.txns.filter((x) => x.isin === s.isin);
              return (
                <li key={s.isin} className="flex justify-between gap-2 py-1.5">
                  <span>
                    {s.scheme} <span className="text-xs opacity-60">({s.debt ? "debt, taxed at slab" : "equity"})</span>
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
