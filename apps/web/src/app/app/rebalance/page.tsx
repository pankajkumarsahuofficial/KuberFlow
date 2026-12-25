"use client";

import { formatINR, toPaise } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import BulkUpload from "@/components/bulk-upload";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { REBALANCE_ACTIONS, rebalanceBulk } from "@/lib/bulk";
import { db, today, userId } from "@/lib/db";

interface Step {
  id: string;
  plan_date: string;
  source: string | null;
  action: string;
  fund: string;
  to_fund: string | null;
  amount_paise: number | null;
  units: number | null;
  note: string | null;
  done_at: string | null;
}

const actionLabel = (a: string) => REBALANCE_ACTIONS.find(([k]) => k === a)?.[1] ?? a;

export default function RebalancePage() {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const empty = { date: today(), action: "buy", fund: "", to_fund: "", amount: "", units: "", source: "PowerUp Money", note: "" };
  const [f, setF] = useState(empty);

  const load = useCallback(async () => {
    const { data, error } = await db().from("rebalance_steps").select("*").order("plan_date", { ascending: false }).order("created_at");
    if (error) return setError(/does not exist|schema cache/i.test(error.message) ? "This page is being set up. Please try again in a few minutes." : error.message);
    setSteps((data ?? []) as Step[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.fund.trim()) return setError("Please enter the fund name.");
    if (f.action === "switch" && !f.to_fund.trim()) return setError("Please enter the fund to switch to.");
    const { error } = await db()
      .from("rebalance_steps")
      .insert({
        user_id: await userId(),
        plan_date: f.date,
        action: f.action,
        fund: f.fund.trim(),
        to_fund: f.action === "switch" ? f.to_fund.trim() : null,
        amount_paise: f.amount ? toPaise(f.amount) : null,
        units: f.units ? Number(f.units) : null,
        source: f.source.trim() || null,
        note: f.note.trim() || null,
      });
    if (error) return setError(error.message);
    setF({ ...empty, date: f.date, source: f.source });
    await load();
  }

  async function toggle(s: Step) {
    const { error } = await db().from("rebalance_steps").update({ done_at: s.done_at ? null : new Date().toISOString() }).eq("id", s.id);
    if (error) return setError(error.message);
    await load();
  }

  async function remove(id: string) {
    const { error } = await db().from("rebalance_steps").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  async function copy(name: string) {
    try {
      await navigator.clipboard.writeText(name);
      setCopied(name);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  const pending = (steps ?? []).filter((s) => !s.done_at);
  const byDate = new Map<string, Step[]>();
  for (const s of steps ?? []) byDate.set(s.plan_date, [...(byDate.get(s.plan_date) ?? []), s]);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Rebalance plan</h1>
      <p className="text-sm opacity-80">
        Keep the rebalancing tips you get (for example from PowerUp Money) as a checklist. Do each step in Groww, then tick it here. KuberFloww
        does not place orders or move money. After you finish, import your latest mutual fund statement on{" "}
        <Link href="/app/portfolio/mf-import" className="underline">
          Import mutual funds
        </Link>{" "}
        so Portfolio shows the new units.
      </p>
      <ErrorNote error={error} />

      {steps && (
        <Card title={pending.length ? `${pending.length} step${pending.length === 1 ? "" : "s"} to do` : "All done"}>
          {steps.length === 0 && <p className="text-sm opacity-60">No tips yet. Add one below or upload a file.</p>}
          {[...byDate].map(([date, list]) => (
            <div key={date} className="mb-3">
              <p className="mb-1 text-xs font-medium opacity-60">
                Tips of {new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </p>
              <ul className="divide-y divide-black/5 dark:divide-white/10">
                {list.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-start gap-3 py-2 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4" checked={!!s.done_at} onChange={() => void toggle(s)} aria-label="Done" />
                    <div className={`min-w-0 flex-1 ${s.done_at ? "line-through opacity-50" : ""}`}>
                      <span className="font-medium">{actionLabel(s.action)}</span> {s.fund}
                      {s.to_fund && <> → {s.to_fund}</>}
                      {(s.amount_paise !== null || s.units !== null) && (
                        <span className="opacity-70">
                          {" "}
                          · {s.amount_paise !== null ? formatINR(Number(s.amount_paise)) : ""}
                          {s.amount_paise !== null && s.units !== null ? " / " : ""}
                          {s.units !== null ? `${Number(s.units)} units` : ""}
                        </span>
                      )}
                      {(s.source || s.note) && <p className="text-xs opacity-60">{[s.source, s.note].filter(Boolean).join(" · ")}</p>}
                    </div>
                    {!s.done_at && (
                      <div className="flex gap-2">
                        <button type="button" className={ghostBtnCls} onClick={() => void copy(s.to_fund ?? s.fund)}>
                          {copied === (s.to_fund ?? s.fund) ? "Copied" : "Copy fund name"}
                        </button>
                        <a className={ghostBtnCls} href="https://groww.in/mutual-funds" target="_blank" rel="noreferrer">
                          Open Groww
                        </a>
                      </div>
                    )}
                    <button type="button" className="text-xs underline opacity-60" onClick={() => void remove(s.id)}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Card>
      )}

      <Card title="Add a tip">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-4">
          <Field label="Tip date">
            <input type="date" className={inputCls} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Action">
            <select className={inputCls} value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>
              {REBALANCE_ACTIONS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Fund">
              <input className={inputCls} value={f.fund} onChange={(e) => setF({ ...f, fund: e.target.value })} placeholder="Fund name as shown in PowerUp" />
            </Field>
          </div>
          {f.action === "switch" && (
            <div className="sm:col-span-2">
              <Field label="Switch to fund">
                <input className={inputCls} value={f.to_fund} onChange={(e) => setF({ ...f, to_fund: e.target.value })} />
              </Field>
            </div>
          )}
          <Field label="Amount (₹, optional)">
            <input className={inputCls} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Units (optional)">
            <input className={inputCls} inputMode="decimal" value={f.units} onChange={(e) => setF({ ...f, units: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Source">
            <input className={inputCls} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
          </Field>
          <Field label="Note (optional)">
            <input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
          <div className="sm:col-span-4">
            <button className={btnCls}>Add tip</button>
          </div>
        </form>
      </Card>

      <BulkUpload {...rebalanceBulk()} onDone={() => void load()} />
    </div>
  );
}
