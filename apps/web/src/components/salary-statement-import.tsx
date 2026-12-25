"use client";

import {
  findPans,
  formatINR,
  linesToTable,
  parseSalaryTable,
  toPaise,
  type SalaryMonth,
} from "@kuberflow/core";
import { useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import { db, userId } from "@/lib/db";
import { pdfLines } from "@/lib/pdf";
import { usePendingFile } from "@/lib/pending-file";
import { TABLE_ACCEPT, readTable } from "@/lib/read-table";

type Row = SalaryMonth & { exists: boolean; include: boolean };

/** Reads a month-wise salary statement (e-Kosh yearly report, payroll Excel, or PDF) into payslips. */
export default function SalaryStatementImport({
  existing,
  onDone,
}: {
  existing: string[];
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [used, setUsed] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pans, setPans] = useState<string[]>([]);
  const [conflict, setConflict] = useState(false);

  usePendingFile("salary", (f, pw) => {
    if (pw) setPassword(pw);
    void read(f, pw);
  });

  async function read(f: File, pw = password) {
    setFile(f);
    setError(null);
    setMsg(null);
    setRows([]);
    setConflict(false);
    try {
      const table = /\.pdf$/i.test(f.name)
        ? linesToTable(await pdfLines(f, pw))
        : await readTable(f, pw);
      const r = parseSalaryTable(table);
      if (!r.found) {
        return setError(
          "Could not find a month-wise salary table in this file. It needs a Month column and columns like Basic, Gross, Income Tax or Net. If it is a scanned PDF, please download the Excel version instead.",
        );
      }
      const ids = findPans(table.map((row) => row.join(" ")));
      setPans(ids);
      if (!(await mayBeSaved(db(), await userId(), "pan", { ids }))) return setConflict(true);
      const have = new Set(existing.map((m) => m.slice(0, 7)));
      setUsed(r.used);
      setRows(
        r.rows.map((x) => ({
          ...x,
          exists: have.has(x.month),
          include: !have.has(x.month),
        })),
      );
    } catch (e) {
      const err = e as Error;
      setError(
        err.name === "PasswordException"
          ? pw
            ? "That password did not open the PDF."
            : "This PDF is password protected. Type the password and press Read again."
          : err.message,
      );
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      const pick = rows.filter((r) => r.include);
      const { error } = await db()
        .from("payslips")
        .upsert(
          pick.map((r) => {
            const gross = r.basic + r.hra + r.special + r.other;
            const ded = r.pf + r.pt + r.tds;
            return {
              user_id: uid,
              month: `${r.month}-01`,
              basic_paise: toPaise(r.basic),
              hra_paise: toPaise(r.hra),
              special_allowance_paise: toPaise(r.special),
              other_earnings_paise: toPaise(r.other),
              pf_employee_paise: toPaise(r.pf),
              professional_tax_paise: toPaise(r.pt),
              tds_paise: toPaise(r.tds),
              net_pay_paise: toPaise(r.net ?? gross - ded),
            };
          }),
          { onConflict: "user_id,month" },
        );
      if (error) throw error;
      await db()
        .from("imports")
        .insert({
          user_id: uid,
          source: "salary_statement",
          file_name: file?.name ?? "salary",
          rows_imported: pick.length,
        });
      await rememberOwner(db(), uid, "pan", { ids: pans });
      setMsg(`Saved ${pick.length} months of salary.`);
      setRows([]);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const count = rows.filter((r) => r.include).length;
  return (
    <Card title="Import salary statement">
      <div className="flex flex-col gap-3 text-sm">
        <p className="opacity-80">
          Upload a month-wise salary statement: the CG e-Kosh{" "}
          <b>Yearly Salary / Deduction</b> report (Employee Corner), or your
          payroll&apos;s Excel or PDF. Each month becomes a payslip. DA and
          regular allowances go to &quot;Special allowance&quot;; GPF/NPS to
          &quot;PF&quot;.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Statement file (Excel, CSV or PDF)">
            <input
              type="file"
              className={inputCls}
              accept={`${TABLE_ACCEPT},.pdf,application/pdf`}
              onChange={(e) =>
                e.target.files?.[0] && void read(e.target.files[0])
              }
            />
          </Field>
          <Field label="Password (only if the file has one)">
            <div className="flex gap-2">
              <input
                type="password"
                autoComplete="off"
                className={inputCls}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Used only on this device"
              />
              {file && (
                <button
                  type="button"
                  className={btnCls}
                  onClick={() => void read(file)}
                >
                  Read again
                </button>
              )}
            </div>
          </Field>
        </div>
        <ErrorNote error={error} />
        {conflict && (
          <OwnerConflict
            source="pan"
            onResolved={(how) => {
              setConflict(false);
              if (how === "cleared") onDone();
              if (how === "skip") setMsg("Nothing was added. The saved data is unchanged.");
              else if (file) void read(file);
            }}
          />
        )}
        {msg && <p className="rounded-lg bg-emerald-600/10 p-2">{msg}</p>}
        {rows.length > 0 && (
          <>
            <p className="opacity-70">
              Columns used: {used.join(", ")}. Please check a few months against
              your statement.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-right tabular-nums">
                <thead className="opacity-70">
                  <tr>
                    <th className="text-left">Save</th>
                    <th className="text-left">Month</th>
                    <th>Gross</th>
                    <th>PF/GPF/NPS</th>
                    <th>Prof. tax</th>
                    <th>Income tax</th>
                    <th>Net</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr
                      key={r.month}
                      className="border-t border-black/5 dark:border-white/10"
                    >
                      <td className="text-left">
                        <input
                          type="checkbox"
                          checked={r.include}
                          onChange={(e) =>
                            setRows((rs) =>
                              rs.map((x, j) =>
                                j === i
                                  ? { ...x, include: e.target.checked }
                                  : x,
                              ),
                            )
                          }
                        />
                      </td>
                      <td className="text-left">
                        {r.month}
                        {r.exists && (
                          <span className="ml-1 text-xs opacity-60">
                            (already saved: tick to replace)
                          </span>
                        )}
                      </td>
                      <td>
                        {formatINR(
                          toPaise(r.basic + r.hra + r.special + r.other),
                        )}
                      </td>
                      <td>{formatINR(toPaise(r.pf))}</td>
                      <td>{formatINR(toPaise(r.pt))}</td>
                      <td>{formatINR(toPaise(r.tds))}</td>
                      <td>
                        {r.net === null ? "—" : formatINR(toPaise(r.net))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className={`${btnCls} self-start`}
              disabled={busy || !count}
              onClick={() => void save()}
            >
              {busy ? "Saving..." : `Save ${count} months`}
            </button>
          </>
        )}
      </div>
    </Card>
  );
}
