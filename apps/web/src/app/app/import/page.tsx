"use client";

import { usePendingFile } from "@/lib/pending-file";
import {
  formatINR,
  guessCategory,
  parseBankPdfLines,
  parseBankTable,
  type BankRow,
} from "@kuberflow/core";
import { useEffect, useState } from "react";
import { pdfLines } from "@/lib/pdf";
import { TABLE_ACCEPT, readTable } from "@/lib/read-table";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import {
  db,
  listAccounts,
  listCategories,
  listTxns,
  userId,
  type Account,
  type Category,
} from "@/lib/db";

type Row = BankRow & {
  categoryId: string;
  duplicate: boolean;
  include: boolean;
};

export default function ImportPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [accountId, setAccountId] = useState("");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [a, c] = await Promise.all([listAccounts(), listCategories()]);
      setAccounts(a);
      setCats(c);
      setAccountId(a.find((x) => x.kind === "bank")?.id ?? a[0]?.id ?? "");
    })().catch((e) => setError((e as Error).message));
  }, []);

  const [password, setPassword] = useState("");
  const [lastFile, setLastFile] = useState<File | null>(null);
  usePendingFile("bank", (f, pw) => {
    if (pw) setPassword(pw);
    void onFile(f, pw);
  });

  async function onFile(file: File, pw = password) {
    setLastFile(file);
    setError(null);
    setDone(null);
    setFileName(file.name);
    // The file is read in the browser only; it is never uploaded or stored.
    let parsed;
    try {
      parsed = /\.pdf$/i.test(file.name)
        ? parseBankPdfLines(await pdfLines(file, pw))
        : parseBankTable(await readTable(file, pw));
    } catch (e) {
      setRows([]);
      const err = e as Error;
      if (err.name === "PasswordException") {
        return setError(
          pw
            ? "That password did not open the PDF. Please check it and try again."
            : "This PDF is password protected. Type its password in the Password box, then press Read again.",
        );
      }
      return setError(err.message);
    }
    if (!parsed.columns) {
      setRows([]);
      return setError(
        /\.pdf$/i.test(file.name)
          ? "Could not find transactions in this PDF. Scanned (photo) statements can't be read. Please download the statement from net banking in Excel or CSV format, or as a normal PDF."
          : "Could not find Date and Narration/Description columns in this file. Please download the statement from your bank in Excel or CSV format.",
      );
    }
    const dates = parsed.rows.map((r) => r.date).sort();
    const existing = dates.length ? await listTxns(dates[0], dates.at(-1)) : [];
    const seen = new Set(
      existing
        .filter((t) => t.account_id === accountId)
        .map((t) => `${t.txn_date}|${t.amount_paise}|${t.kind}`),
    );
    const byName = new Map(cats.map((c) => [`${c.kind}|${c.name}`, c.id]));
    setSkipped(parsed.skipped);
    setRows(
      parsed.rows.map((r) => {
        const duplicate = seen.has(`${r.date}|${r.amountPaise}|${r.kind}`);
        return {
          ...r,
          categoryId:
            byName.get(`${r.kind}|${guessCategory(r.description, r.kind)}`) ??
            "",
          duplicate,
          include: !duplicate,
        };
      }),
    );
  }

  async function importRows() {
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      const chosen = rows.filter((r) => r.include);
      const imp = await db()
        .from("imports")
        .insert({
          user_id: uid,
          source: "bank_csv",
          file_name: fileName,
          rows_imported: chosen.length,
          rows_skipped: rows.length - chosen.length + skipped,
        })
        .select("id")
        .single();
      if (imp.error) throw new Error(imp.error.message);
      for (let i = 0; i < chosen.length; i += 500) {
        const { error } = await db()
          .from("transactions")
          .insert(
            chosen.slice(i, i + 500).map((r) => ({
              user_id: uid,
              account_id: accountId,
              kind: r.kind,
              amount_paise: r.amountPaise,
              txn_date: r.date,
              note: r.description.slice(0, 200),
              category_id: r.categoryId || null,
              import_id: imp.data.id,
            })),
          );
        if (error) throw new Error(error.message);
      }
      setDone(`${chosen.length} entries imported.`);
      setRows([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const count = rows.filter((r) => r.include).length;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Bank statement import</h1>
      <p className="text-sm opacity-70">
        Download your statement from net banking in <b>Excel (.xlsx)</b> or{" "}
        <b>CSV</b> format (HDFC, SBI, ICICI, Axis and Kotak all work). The file
        is read only in your browser and is never uploaded.
      </p>
      <ErrorNote error={error} />
      {done && (
        <p className="rounded-lg bg-emerald-600/10 p-2 text-sm">{done}</p>
      )}
      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Into account">
            <select
              className={inputCls}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Statement file (Excel, CSV or PDF)">
            <input
              type="file"
              accept={`${TABLE_ACCEPT.replace(",.json", "").replace(",application/json", "")},.pdf,application/pdf`}
              className={inputCls}
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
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
                placeholder="Used only on this device, never saved"
              />
              {lastFile && (
                <button
                  type="button"
                  className={btnCls}
                  onClick={() => void onFile(lastFile)}
                >
                  Read again
                </button>
              )}
            </div>
          </Field>
        </div>
      </Card>
      {rows.length > 0 && (
        <Card
          title={`Preview: ${rows.length} entries`}
          right={
            <button
              className={btnCls}
              disabled={busy || !count}
              onClick={importRows}
            >
              {busy ? "Importing..." : `Import ${count}`}
            </button>
          }
        >
          {rows.some((r) => r.duplicate) && (
            <p className="mb-2 text-xs opacity-70">
              Entries that look like they already exist have been unticked.
            </p>
          )}
          <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
            {rows.map((r, i) => (
              <li
                key={i}
                className={`flex flex-wrap items-center gap-2 py-2 ${r.include ? "" : "opacity-50"}`}
              >
                <input
                  type="checkbox"
                  checked={r.include}
                  onChange={(e) => update(i, { include: e.target.checked })}
                />
                <span className="w-24 text-xs tabular-nums opacity-70">
                  {r.date}
                </span>
                <span className="min-w-0 flex-1 truncate">{r.description}</span>
                <select
                  className={`${inputCls} w-36`}
                  value={r.categoryId}
                  onChange={(e) => update(i, { categoryId: e.target.value })}
                >
                  <option value="">Uncategorised</option>
                  {cats
                    .filter((c) => c.kind === r.kind)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <span
                  className={`w-28 text-right tabular-nums ${r.kind === "income" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}
                >
                  {r.kind === "income" ? "+" : "-"}
                  {formatINR(r.amountPaise, { decimals: true })}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
