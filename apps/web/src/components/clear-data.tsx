"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, ghostBtnCls, inputCls } from "@/components/ui";
import type { Conflict, OwnerRow } from "@/lib/data-owner";
import { SOURCE_NAME, acceptPending, clearSaved, describeSaved, dropPending, listSaved, loadConflict, type SavedSource } from "@/lib/saved-data";

const dangerCls = "rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
const ownerText = (o: OwnerRow) => {
  const id = o.owner_id === "unverified" || o.owner_id.startsWith("name:") ? "" : o.owner_id;
  return id && o.owner_name ? `${id} (${o.owner_name})` : id || o.owner_name || "account number not shown";
};

/** Deleting cannot be undone, so it needs the word CLEAR typed first. */
function ConfirmClear({ scope, label, onDone, onCancel }: { scope: string; label: string; onDone: () => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await clearSaved(scope);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-red-700/40 p-3 text-sm">
      <p>
        This permanently deletes <b>{label}</b>. It cannot be undone.{" "}
        <Link href="/app/settings" className="underline">
          Download your data
        </Link>{" "}
        first if you may need it. Type <b>CLEAR</b> to confirm.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input className={`${inputCls} !w-36`} value={text} onChange={(e) => setText(e.target.value)} placeholder="CLEAR" aria-label="Type CLEAR to confirm" />
        <button type="button" className={dangerCls} disabled={busy || text.trim() !== "CLEAR"} onClick={() => void run()}>
          {busy ? "Clearing..." : "Clear"}
        </button>
        <button type="button" className={ghostBtnCls} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}

const PERSON_WHAT = "This file belongs to another person";

/**
 * Shown when a new file or broker account looks like another person's. One login holds one person's
 * data: nothing has been saved, and nothing can be until the other person's data is cleared.
 */
export function OwnerConflict({ source, onResolved }: { source: string; onResolved: (how: "skip" | "mine" | "cleared") => void }) {
  const bank = source.startsWith("bank:");
  const [info, setInfo] = useState<Conflict | null>(null);
  const [saved, setSaved] = useState("");
  const [asking, setAsking] = useState<"clear" | "mine" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const c = await loadConflict(source);
      setSaved(await describeSaved(c.scope));
      setInfo(c);
    })().catch((e) => setError((e as Error).message));
  }, [source]);

  async function act(how: "skip" | "mine") {
    setBusy(true);
    setError(null);
    try {
      await (how === "mine" ? acceptPending(source) : dropPending(source));
      onResolved(how);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const thing = bank ? "bank account" : `${SOURCE_NAME[source] ?? "broker"} account`;
  const old = info ? [...new Set(info.saved.map(ownerText))] : [];
  return (
    <section role="alert" className="mt-3 rounded-xl border border-amber-600/60 bg-amber-500/10 p-4 text-sm">
      {!info && !error && <p>Checking whose data this is…</p>}
      {info && (
        <>
          <h2 className="font-semibold">
            {!info.certain
              ? `This is a different ${thing} from the one already saved`
              : source === "pan" || source === "person" || source === "mf" || bank
                ? PERSON_WHAT
                : `This ${thing} belongs to another person`}
          </h2>
          <ul className="mt-2 list-disc pl-5">
            <li>
              Already saved: {old.length ? old.join(", ") : "account number not recorded"}
              {saved && ` · ${saved}`}
            </li>
            {info.pending && <li>New: {ownerText(info.pending)}</li>}
          </ul>
          <p className="mt-2">
            <b>Not saved.</b>{" "}
            {info.certain
              ? "One login keeps only one person's data. Clear the saved data first, or use a separate login for the other person."
              : "One login keeps only one person's data. If this is another person's, clear the saved data first or use a separate login for them."}
          </p>
          {bank && !info.certain && <p className="mt-1 opacity-80">If this is another bank account of yours, choose that account above, or add it on the Accounts page.</p>}
          {info.certain && info.saved.some((r) => r.source === "profile") && (
            <p className="mt-1 opacity-80">
              The name on your{" "}
              <Link href="/app/profile" className="underline">
                Profile
              </Link>{" "}
              is compared too. If it is wrong, correct it there.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => void act("skip")}>
              Don&apos;t add the new data
            </button>
            <button type="button" className={`${ghostBtnCls} text-red-700 dark:text-red-400`} disabled={busy} onClick={() => setAsking("clear")}>
              Clear the saved data first
            </button>
            {!info.certain && (
              <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => setAsking("mine")}>
                It is my own second account
              </button>
            )}
          </div>
          {asking === "clear" && (
            <ConfirmClear
              scope={info.scope}
              label={info.scope === "all" ? `everything saved in this login${saved ? ` (${saved}, and all other entries)` : ""}, except Tax Records files` : saved || "the saved data"}
              onDone={() => onResolved("cleared")}
              onCancel={() => setAsking(null)}
            />
          )}
          {asking === "mine" && (
            <div className="mt-2 rounded-lg border border-amber-600/60 p-3">
              <p>KuberFloww could not read a name to check this. Are both accounts in your own name? If not, two people&apos;s figures will be mixed in your tax.</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => void act("mine")}>
                  Yes, both are in my name
                </button>
                <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => setAsking(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      )}
      <ErrorNote error={error} />
    </section>
  );
}

/** Settings: see whose data is saved from each source, and clear one source or everything. */
export function ClearDataCard() {
  const [rows, setRows] = useState<SavedSource[] | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await listSaved());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  const done = (name: string) => () => {
    setAsking(null);
    setMsg(`${name} cleared.`);
    void load();
  };

  return (
    <Card title="Clear saved data">
      <p className="text-sm opacity-80">
        If someone else&apos;s broker account or bank statement was added here, clear just that part. Your login stays. Data you do not clear stays saved, and new
        imports are added to it.
      </p>
      {msg && <p className="mt-2 rounded-lg bg-emerald-600/10 p-2 text-sm">{msg}</p>}
      <ErrorNote error={error} />
      {rows && (
        <ul className="mt-2 divide-y divide-black/5 text-sm dark:divide-white/10">
          {rows.map((r) => (
            <li key={r.scope} className="py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="font-medium">{r.name}</span>
                  <span className="block text-xs opacity-70">
                    {[r.what, ...r.owners.map(ownerText)].join(" · ")}
                  </span>
                </span>
                <button type="button" className={ghostBtnCls} aria-label={`Clear ${r.name}`} onClick={() => setAsking(r.scope)}>
                  Clear
                </button>
              </div>
              {asking === r.scope && <ConfirmClear scope={r.scope} label={`${r.what} (${r.name})`} onDone={done(r.name)} onCancel={() => setAsking(null)} />}
            </li>
          ))}
          <li className="py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0">
                <span className="font-medium">Everything</span>
                <span className="block text-xs opacity-70">
                  All entries, trades, salary, tax figures, profile details, broker keys and login IDs. Files in Tax Records are not touched.
                </span>
              </span>
              <button type="button" className={ghostBtnCls} aria-label="Clear everything" onClick={() => setAsking("all")}>
                Clear
              </button>
            </div>
            {asking === "all" && (
              <ConfirmClear scope="all" label="everything saved in this login, except Tax Records files" onDone={done("Everything")} onCancel={() => setAsking(null)} />
            )}
          </li>
        </ul>
      )}
    </Card>
  );
}
