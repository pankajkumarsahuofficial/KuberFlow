"use client";

import { usePendingFile } from "@/lib/pending-file";
import { findPans, fromPaise, parseForm16Lines, toPaise } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { db, fyOf, today, userId } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";
import type { Form16Row } from "@/lib/tax-data";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const FIELDS = [
  ["gross", "Gross salary (section 17(1) + 17(2) + 17(3))"],
  ["exempt", "Exempt allowances under section 10 (HRA, LTA etc.)"],
  ["pt", "Professional tax"],
  ["tds", "TDS deducted by employer"],
] as const;
type Key = (typeof FIELDS)[number][0];
const blank = { fy: "", employer: "", tan: "", gross: "", exempt: "", pt: "", tds: "" };

export default function Form16Page() {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [auto, setAuto] = useState(false);
  usePendingFile("form16", (f, pw) => {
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
  const [form, setForm] = useState<typeof blank | null>(null);
  const [rows, setRows] = useState<Form16Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pans, setPans] = useState<string[]>([]);
  const [conflict, setConflict] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await db().from("form16").select("*").order("fy", { ascending: false });
    if (error) {
      setError(/does not exist|schema cache/i.test(error.message) ? "This feature is being set up. Please try again in a few minutes." : error.message);
      return;
    }
    setRows((data ?? []) as Form16Row[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  async function read(e?: React.FormEvent) {
    e?.preventDefault();
    if (!file) return;
    setConflict(false);
    setForm(null);
    setPans([]);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const lines = await pdfLines(file, password);
      if (lines.length < 5) {
        setError("This PDF has no readable text (it looks like a scanned copy). Please download Form 16 from TRACES or your payroll portal as a normal PDF, or type the figures in below.");
        return;
      }
      const ids = findPans(lines);
      setPans(ids);
      if (!(await mayBeSaved(db(), await userId(), "pan", { ids }))) return setConflict(true);
      const d = parseForm16Lines(lines);
      const s = (n: number | null) => (n === null ? "" : String(n));
      setForm({ fy: d.fy ?? fyOf(today()), employer: d.employer ?? "", tan: d.tan ?? "", gross: s(d.grossSalary), exempt: s(d.exemptAllowances), pt: s(d.professionalTax), tds: s(d.tds) });
      if (d.grossSalary === null && d.tds === null) setError("Could not find figures in this PDF. Please type them in below from your Form 16.");
    } catch (err) {
      const msg = (err as Error).message;
      setError((err as Error).name === "PasswordException" || /password/i.test(msg) ? (password ? "That password did not open the PDF. Form 16 from TRACES usually has no password; payroll ones often use PAN or date of birth." : "This PDF needs a password. Enter it and try again.") : msg);
    } finally {
      setBusy(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setError(null);
    if (!/^\d{4}-\d{2}$/.test(form.fy)) return setError("Financial year should look like 2026-27.");
    if (!form.employer.trim()) return setError("Enter the employer name.");
    const { error } = await db()
      .from("form16")
      .upsert(
        {
          user_id: await userId(),
          fy: form.fy,
          employer: form.employer.trim(),
          tan: form.tan.trim() || null,
          gross_salary_paise: toPaise(form.gross || 0),
          exempt_allowances_paise: toPaise(form.exempt || 0),
          professional_tax_paise: toPaise(form.pt || 0),
          tds_paise: toPaise(form.tds || 0),
        },
        { onConflict: "user_id,fy,employer" },
      );
    if (error) return setError(error.message);
    await rememberOwner(db(), await userId(), "pan", { ids: pans }).catch((err) => setError((err as Error).message));
    setSaved(true);
    setForm(null);
    setFile(null);
    await load();
  }

  async function remove(id: string) {
    const { error } = await db().from("form16").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Form 16 import</h1>
      <p className="text-sm opacity-70">
        Upload the Form 16 PDF from your employer. KuberFloww reads gross salary, exemptions, professional tax and TDS. Once a Form 16 is saved for a
        year, <Link href="/app/tax" className="underline">My tax</Link> and <Link href="/app/itr" className="underline">ITR</Link> use it in place of
        your payslips. If you changed jobs, add one Form 16 per employer.
      </p>
      <p className="text-xs opacity-60">The PDF is read inside your browser and is never uploaded. Only the figures you save are stored.</p>
      <ErrorNote error={error} />
      {saved && <p className="text-sm text-emerald-700 dark:text-emerald-400">Saved. My tax now uses these figures.</p>}

      <Card title="1. Choose the PDF">
        <form onSubmit={read} className="grid gap-3 sm:grid-cols-3">
          <Field label="Form 16 PDF">
            <input type="file" accept="application/pdf" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="PDF password (only if it has one)">
            <input type="password" autoComplete="off" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex items-end gap-2">
            <button className={btnCls} disabled={!file || busy}>
              {busy ? "Reading..." : "Read Form 16"}
            </button>
            <button type="button" className={ghostBtnCls} onClick={() => { setPans([]); setForm({ ...blank, fy: fyOf(today()) }); }}>
              Type it in
            </button>
          </div>
        </form>
      </Card>

      {conflict && (
        <OwnerConflict
          source="pan"
          onResolved={(how) => {
            setConflict(false);
            void load();
            if (how !== "skip") void read();
          }}
        />
      )}
      {form && (
        <Card title="2. Check and save">
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-3">
            <Field label="Financial year">
              <input className={inputCls} value={form.fy} onChange={(e) => setForm({ ...form, fy: e.target.value })} placeholder="2026-27" />
            </Field>
            <Field label="Employer">
              <input className={inputCls} value={form.employer} onChange={(e) => setForm({ ...form, employer: e.target.value })} />
            </Field>
            <Field label="Employer TAN">
              <input className={inputCls} value={form.tan} onChange={(e) => setForm({ ...form, tan: e.target.value.toUpperCase() })} />
            </Field>
            {FIELDS.map(([k, name]) => (
              <Field key={k} label={`${name} (₹)`}>
                <input className={inputCls} inputMode="decimal" value={form[k as Key]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </Field>
            ))}
            <div className="sm:col-span-3">
              <button className={btnCls}>Save Form 16</button>
            </div>
          </form>
          <p className="mt-2 text-xs opacity-60">Please match these against your Form 16 before saving. Layouts differ between employers.</p>
        </Card>
      )}

      <Card title="Saved Form 16s">
        {rows.length === 0 ? (
          <p className="text-sm opacity-60">None yet. Until you add one, My tax uses your payslips.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs opacity-60">
                <th className="py-1">Year</th>
                <th>Employer</th>
                <th className="text-right">Gross salary</th>
                <th className="text-right">TDS</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1.5">FY {r.fy}</td>
                  <td>{r.employer}</td>
                  <td className="text-right tabular-nums">{inr(fromPaise(Number(r.gross_salary_paise)))}</td>
                  <td className="text-right tabular-nums">{inr(fromPaise(Number(r.tds_paise)))}</td>
                  <td className="text-right">
                    <button className={ghostBtnCls} onClick={() => remove(r.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
