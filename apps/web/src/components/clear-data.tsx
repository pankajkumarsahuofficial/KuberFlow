"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorNote, ghostBtnCls, inputCls } from "@/components/ui";
import type { OwnerRow } from "@/lib/data-owner";
import { SOURCE_NAME, acceptPending, clearSaved, describeSaved, dropPending, listOwners, listSaved, type SavedSource } from "@/lib/saved-data";

const dangerCls = "rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
const ownerText = (o: OwnerRow) => (o.owner_id === "unverified" ? "account number not shown" : `${o.owner_id}${o.owner_name ? ` (${o.owner_name})` : ""}`);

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
        <input className={`${inputCls} w-32`} value={text} onChange={(e) => setText(e.target.value)} placeholder="CLEAR" aria-label="Type CLEAR to confirm" />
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

const WHAT: Record<string, string> = { pan: "This document has a different person's PAN", mf: "These mutual fund transactions look like someone else's" };

/** Asks what to do when a new file or broker account looks like another person's. Nothing has been saved at this point. */
export function OwnerConflict({ source, onResolved }: { source: string; onResolved: (how: "skip" | "both" | "cleared") => void }) {
  const bank = source.startsWith("bank:");
  // A different PAN means a different person, so the clean start is everything, not one source.
  const scope = source === "pan" ? "all" : source;
  const [owners, setOwners] = useState<OwnerRow[]>([]);
  const [saved, setSaved] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([listOwners(), describeSaved(scope)])
      .then(([o, s]) => {
        setOwners(o.filter((r) => r.source === source));
        setSaved(s);
      })
      .catch((e) => setError((e as Error).message));
  }, [source, scope]);

  async function act(how: "skip" | "both") {
    setBusy(true);
    setError(null);
    try {
      await (how === "both" ? acceptPending(source) : dropPending(source));
      onResolved(how);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const old = owners.filter((o) => o.status === "ok").map(ownerText);
  const now = owners.find((o) => o.status === "pending");
  return (
    <section role="alert" className="mt-3 rounded-xl border border-amber-600/60 bg-amber-500/10 p-4 text-sm">
      <h2 className="font-semibold">
        {WHAT[source] ?? (bank ? "This statement is from a different bank account" : `This ${SOURCE_NAME[source] ?? "broker"} account looks like someone else's`)}
      </h2>
      <ul className="mt-2 list-disc pl-5">
        <li>
          Already saved: {old.length ? old.join(", ") : "account number not recorded"}
          {saved && ` · ${saved}`}
        </li>
        {now && <li>New: {ownerText(now)}</li>}
      </ul>
      <p className="mt-2">Nothing has been added or deleted. What should Kuberflow do?</p>
      {bank && <p className="mt-1 opacity-80">If this is another bank account of yours, choose that account above instead, or add it on the Accounts page.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => void act("skip")}>
          Don&apos;t add the new data
        </button>
        <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => void act("both")}>
          Both are mine, keep both
        </button>
        <button type="button" className={`${ghostBtnCls} text-red-700 dark:text-red-400`} disabled={busy} onClick={() => setAsking(true)}>
          Clear the old data, use the new
        </button>
      </div>
      {asking && (
        <ConfirmClear
          scope={scope}
          label={scope === "all" ? `everything saved in this login${saved ? ` (${saved}, and all other entries)` : ""}, except Tax Records files` : saved || "the saved data"}
          onDone={() => onResolved("cleared")}
          onCancel={() => setAsking(false)}
        />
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
