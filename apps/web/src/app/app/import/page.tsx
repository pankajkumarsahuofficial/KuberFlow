"use client";

import { usePendingFile } from "@/lib/pending-file";
import {
  findBankAccount,
  findHolder,
  formatINR,
  guessCategory,
  markBankDuplicates,
  parseBankPdfLines,
  parseBankTable,
  payerOf,
  type BankRow,
} from "@kuberflow/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { pdfLines } from "@/lib/pdf";
import { TABLE_ACCEPT, readTable } from "@/lib/read-table";
import { OwnerConflict } from "@/components/clear-data";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { incomeChoices, learnedCategories, realCategories } from "@/lib/income-sorting";
import { mayBeSaved, rememberOwner } from "@/lib/data-owner";
import {
  db,
  listAccounts,
  listCategories,
  userId,
  type Account,
  type Category,
} from "@/lib/db";

type Row = BankRow & {
  categoryId: string;
  duplicate: boolean;
  include: boolean;
};

interface SavedEntry {
  date: string;
  amountPaise: number;
  kind: string;
  imported: boolean;
}

/** Entries already saved in an account for the days a statement covers. */
async function savedEntries(accountId: string, rows: BankRow[]) {
  const dates = rows.map((r) => r.date).sort();
  const out: SavedEntry[] = [];
  if (!dates.length || !accountId) return out;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db()
      .from("transactions")
      .select("txn_date,amount_paise,kind,import_id")
      .eq("account_id", accountId)
      .gte("txn_date", dates[0]!)
      .lte("txn_date", dates.at(-1)!)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const t of data)
      out.push({
        date: t.txn_date,
        amountPaise: Number(t.amount_paise),
        kind: t.kind,
        imported: t.import_id !== null,
      });
    if (data.length < 1000) return out;
  }
}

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

  /** Last digits of the account number printed on the statement, when there is one. */
  const [accountNo, setAccountNo] = useState<string | null>(null);
  const [holder, setHolder] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [statement, setStatement] = useState<BankRow[]>([]);

  /** Loaded once and shared, because a file handed over by the Sync page can arrive before the lists. */
  const lists = useRef<Promise<{ cats: Category[]; first: string }> | null>(null);
  const loadLists = useCallback(() => {
    lists.current ??= (async () => {
      const [a, c] = await Promise.all([listAccounts(), listCategories()]);
      const first = a.find((x) => x.kind === "bank")?.id ?? a[0]?.id ?? "";
      setAccounts(a);
      setCats(c);
      setAccountId((id) => id || first);
      return { cats: c, first };
    })();
    return lists.current;
  }, []);
  useEffect(() => {
     
    void loadLists().catch((e) => setError((e as Error).message));
  }, [loadLists]);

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
    let lines: string[];
    try {
      if (/\.pdf$/i.test(file.name)) {
        lines = await pdfLines(file, pw);
        parsed = parseBankPdfLines(lines);
      } else {
        const table = await readTable(file, pw);
        lines = table.map((r) => r.join(" "));
        parsed = parseBankTable(table);
      }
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
    const no = findBankAccount(lines);
    const who = findHolder(lines);
    setAccountNo(no);
    setHolder(who);
    setSkipped(parsed.skipped);
    try {
      const { first } = await loadLists();
      await preview(parsed.rows, accountId || first, no, who);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Shows the entries, with the ones this account already has unticked. */
  async function preview(
    found: BankRow[],
    account: string,
    no: string | null,
    who: string | null,
  ) {
    setConflict(false);
    const { cats } = await loadLists();
    const saved = await savedEntries(account, found);
    const imported = saved.filter((s) => s.imported);
    const ok = await mayBeSaved(db(), await userId(), `bank:${account}`, {
      ids: no ? [no] : [],
      name: who,
      overlap: {
        saved: imported.length,
        matched: markBankDuplicates(imported, found).filter((r) => r.duplicate).length,
      },
    });
    setStatement(found);
    if (!ok) {
      setRows([]);
      setConflict(true);
      return;
    }
    // What the person chose for this payer before wins over the guess from the words.
    const learned = await learnedCategories();
    const byName = new Map(cats.map((c) => [`${c.kind}|${c.name}`, c.id]));
    setRows(
      markBankDuplicates(found, saved).map((r) => ({
        ...r,
        categoryId:
          learned.get(`${r.kind}|${payerOf(r.description)}`) ??
          byName.get(`${r.kind}|${guessCategory(r.description, r.kind)}`) ?? "",
        include: !r.duplicate,
      })),
    );
  }

  function chooseAccount(id: string) {
    setAccountId(id);
    if (statement.length && (rows.length || conflict))
      void preview(statement, id, accountNo, holder).catch((e) =>
        setError((e as Error).message),
      );
  }

  async function importRows() {
    setBusy(true);
    setError(null);
    try {
      const uid = await userId();
      // Check again just before saving, in case the same statement was imported in another tab meanwhile.
      // An entry the user ticked although it looked like a repeat is kept.
      const again = markBankDuplicates(rows, await savedEntries(accountId, rows));
      const chosen = rows.filter(
        (r, i) => r.include && (r.duplicate || !again[i]!.duplicate),
      );
      if (!chosen.length) {
        setDone("Nothing new to import: all these entries are already saved.");
        setRows([]);
        return;
      }
      const real = await realCategories(chosen.map((r) => r.categoryId).filter(Boolean));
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
              category_id: real.get(r.categoryId) ?? null,
              import_id: imp.data.id,
            })),
          );
        if (error) throw new Error(error.message);
      }
      await rememberOwner(db(), uid, `bank:${accountId}`, {
        ids: accountNo ? [accountNo] : [],
        name: holder,
      });
      setDone(
        `${chosen.length} entries imported.${chosen.some((r) => r.kind === "income" && !r.categoryId) ? " Some money received has no category yet: open Income sorting to add it to your tax." : ""}`,
      );
      setRows([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  /** A category chosen for one entry is used for the payer's other entries in this statement too. */
  function chooseCategory(i: number, categoryId: string) {
    const payer = payerOf(rows[i]!.description);
    setRows((rs) =>
      rs.map((r, j) => (j === i || (payer && r.kind === rs[i]!.kind && payerOf(r.description) === payer) ? { ...r, categoryId } : r)),
    );
  }
  const incomeCats = incomeChoices(cats);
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
              onChange={(e) => chooseAccount(e.target.value)}
              disabled={busy}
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
      {conflict && (
        <OwnerConflict
          key={accountId}
          source={`bank:${accountId}`}
          onResolved={(how) => {
            setConflict(false);
            if (how === "skip") {
              setStatement([]);
              setDone("Nothing was added. The saved data is unchanged.");
            } else
              void preview(statement, accountId, accountNo, holder).catch((e) =>
                setError((e as Error).message),
              );
          }}
        />
      )}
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
                  onChange={(e) => chooseCategory(i, e.target.value)}
                >
                  <option value="">Uncategorised</option>
                  {(r.kind === "income"
                    ? incomeCats
                    : cats.filter((c) => c.kind === r.kind)
                  ).map((c) => (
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
