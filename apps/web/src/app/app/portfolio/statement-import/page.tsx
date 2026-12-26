"use client";

import { usePendingFile } from "@/lib/pending-file";
import { findPans, parseDepositoryCas, toPaise, type DepositoryCas } from "@kuberflow/core";
import { useEffect, useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { NoFile, Saved } from "@/components/import-step";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { db, userId } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export default function StatementImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [auto, setAuto] = useState(false);
  usePendingFile("depository", (f, pw) => {
    setFile(f);
    setPassword(pw);
    setAuto(true);
  });
  useEffect(() => {
    if (!auto || !file) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- run once for a file handed over by the Data page
    setAuto(false);
    void read({ preventDefault() {} } as React.FormEvent);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read() uses the file and password just set
  }, [auto, file]);
  const [cas, setCas] = useState<DepositoryCas | null>(null);
  const [asOn, setAsOn] = useState("");
  const [pans, setPans] = useState<string[]>([]);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function read(e?: React.FormEvent) {
    e?.preventDefault();
    if (!file) return;
    setConflict(false);
    setCas(null);
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const lines = await pdfLines(file, password.trim());
      const r = parseDepositoryCas(lines);
      if (r.holdings.length === 0) throw new Error("No holdings found. Please make sure this is the NSDL or CDSL consolidated account statement (CAS).");
      const ids = findPans(lines);
      setPans(ids);
      if (!(await mayBeSaved(db(), await userId(), "pan", { ids }))) return setConflict(true);
      setCas(r);
      setAsOn(r.asOn ?? "");
    } catch (err) {
      const msg = (err as Error).message;
      setError(/password/i.test(msg) ? "Wrong or missing password. For NSDL and CDSL CAS it is your PAN in capital letters, like ABCDE1234F." : msg);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!cas) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOn)) return setError("Enter the statement date.");
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      // One snapshot per statement date: importing the same statement again replaces it, never doubles it.
      const { error } = await db()
        .from("statement_holdings")
        .upsert(
          cas.holdings.map((h) => ({
            user_id: uid,
            source: cas.source,
            as_on: asOn,
            isin: h.isin,
            name: h.name,
            kind: h.kind,
            qty: h.qty,
            price: h.price,
            value_paise: toPaise(h.value),
          })),
          { onConflict: "user_id,source,as_on,isin" },
        );
      if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? "This feature is being set up. Please try again in a few minutes." : error.message);
      await rememberOwner(db(), uid, "pan", { ids: pans });
      setDone(`${cas.holdings.length} holdings saved for ${asOn}.`);
      setCas(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const total = cas ? cas.holdings.reduce((n, h) => n + h.value, 0) : 0;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Check NSDL / CDSL statement</h1>
      <p className="text-sm opacity-70">
        The depository statement (CAS) lists every share, bond and mutual fund you hold across all brokers on one date. KuberFloww uses it to
        show your full holdings and to spot anything missing from your trades. For tax (buy dates and gains), broker tradebooks and the CAMS
        mutual fund CAS are still needed.
      </p>
      <ErrorNote error={error} />
      {done && <Saved text={done} href="/app/portfolio" link="View portfolio" />}
      {!file && <NoFile what="a demat statement" help="depository" />}
      {busy && !cas && <p role="status" className="text-sm opacity-70">Reading {file?.name}…</p>}
      {conflict && (
        <OwnerConflict
          source="pan"
          onResolved={(how) => {
            setConflict(false);
            if (how === "skip") setDone("Nothing was added. The saved data is unchanged.");
            else void read();
          }}
        />
      )}
      {cas && (
        <Card title={`${cas.holdings.length} holdings, ${inr(total)}`}>
          <div className="mb-3 grid gap-3 sm:grid-cols-3">
            <Field label="Statement date">
              <input type="date" className={inputCls} value={asOn} onChange={(e) => setAsOn(e.target.value)} />
            </Field>
            <div className="flex items-end">
              <button className={btnCls} onClick={save} disabled={busy}>
                Save holdings
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs opacity-60">
                  <th className="py-1">Name</th>
                  <th>Type</th>
                  <th className="text-right">Quantity</th>
                  <th className="text-right">Price</th>
                  <th className="text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {cas.holdings.map((h) => (
                  <tr key={h.isin} className="border-t border-black/5 dark:border-white/10">
                    <td className="py-1.5">
                      {h.name}
                      <span className="block font-mono text-xs opacity-50">{h.isin}</span>
                    </td>
                    <td className="text-xs">{h.kind === "MF" ? "Mutual fund" : h.kind === "EQ" ? "Share" : "Other"}</td>
                    <td className="text-right tabular-nums">{h.qty}</td>
                    <td className="text-right tabular-nums">{h.price}</td>
                    <td className="text-right tabular-nums">{inr(h.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs opacity-60">Please check a few lines against your statement. Importing the same statement again replaces it.</p>
        </Card>
      )}
    </div>
  );
}
