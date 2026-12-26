"use client";

import { formatINR, nextPremiumDate, toPaise, yearlyPremium, type PremiumFrequency } from "@kuberflow/core";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { FREQUENCIES, POLICY_KINDS, insuranceBulk } from "@/lib/bulk";
import { db, today, userId } from "@/lib/db";

interface Policy {
  id: string;
  kind: string;
  insurer: string;
  policy_no: string | null;
  cover_paise: number | null;
  premium_paise: number;
  frequency: PremiumFrequency;
  next_due: string | null;
  end_date: string | null;
  note: string | null;
}

const label = (list: [string, string][], k: string) => list.find(([x]) => x === k)?.[1] ?? k;
const dateIN = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function InsurancePage() {
  const [rows, setRows] = useState<Policy[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const empty = { kind: "health", insurer: "", policy_no: "", cover: "", premium: "", frequency: "yearly", next_due: "", end: "", note: "" };
  const [f, setF] = useState(empty);
  const t = today();

  const load = useCallback(async () => {
    const { data, error } = await db().from("insurance_policies").select("*").order("created_at");
    if (error) return setError(/does not exist|schema cache/i.test(error.message) ? "This page is being set up. Please try again in a few minutes." : error.message);
    setRows((data ?? []).map((p) => ({ ...p, premium_paise: Number(p.premium_paise), cover_paise: p.cover_paise === null ? null : Number(p.cover_paise) })) as Policy[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.insurer.trim() || !(Number(f.premium) >= 0) || f.premium === "") return setError("Please fill in the insurer and premium.");
    const { error } = await db()
      .from("insurance_policies")
      .insert({
        user_id: await userId(),
        kind: f.kind,
        insurer: f.insurer.trim(),
        policy_no: f.policy_no.trim() || null,
        cover_paise: f.cover ? toPaise(f.cover) : null,
        premium_paise: toPaise(f.premium),
        frequency: f.frequency,
        next_due: f.next_due || null,
        end_date: f.end || null,
        note: f.note.trim() || null,
      });
    if (error) return setError(error.message);
    setF({ ...empty, kind: f.kind });
    await load();
  }

  async function remove(id: string) {
    const { error } = await db().from("insurance_policies").delete().eq("id", id);
    if (error) return setError(error.message);
    await load();
  }

  const active = (rows ?? []).filter((p) => !p.end_date || p.end_date >= t);
  const yearly = active.reduce((n, p) => n + yearlyPremium(p.premium_paise, p.frequency), 0);
  const lifeCover = active.filter((p) => p.kind === "term" || p.kind === "life").reduce((n, p) => n + (p.cover_paise ?? 0), 0);
  const healthCover = active.filter((p) => p.kind === "health").reduce((n, p) => n + (p.cover_paise ?? 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Insurance</h1>
      <p className="text-sm opacity-80">
        Keep all your policies in one place with premium due dates. Upcoming premiums show on Home. Premiums you pay can save tax under the old
        regime: health under 80D and life under 80C; add them on{" "}
        <Link href="/app/tax" className="underline">
          My tax
        </Link>
        .
      </p>
      <ErrorNote error={error} />
      {rows && (
        <Card title={`Premiums ${formatINR(yearly)} a year`}>
          <div className="mb-3 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs opacity-60">Life cover (term + life)</p>
              <p className="font-semibold tabular-nums">{formatINR(lifeCover)}</p>
            </div>
            <div>
              <p className="text-xs opacity-60">Health cover</p>
              <p className="font-semibold tabular-nums">{formatINR(healthCover)}</p>
            </div>
          </div>
          {rows.length === 0 && <p className="text-sm opacity-60">No policies yet.</p>}
          <ul className="divide-y divide-black/5 dark:divide-white/10">
            {rows.map((p) => {
              const due = nextPremiumDate(p.next_due, p.frequency, t);
              const ended = p.end_date && p.end_date < t;
              return (
                <li key={p.id} className={`flex flex-wrap items-start justify-between gap-2 py-2 text-sm ${ended ? "opacity-50" : ""}`}>
                  <div className="min-w-0">
                    <p className="font-medium">
                      {p.insurer} <span className="text-xs font-normal opacity-60">· {label(POLICY_KINDS, p.kind)}</span>
                    </p>
                    <p className="text-xs opacity-60">
                      {[p.policy_no, p.cover_paise ? `Cover ${formatINR(p.cover_paise)}` : null, ended ? `Ended ${dateIN(p.end_date!)}` : due ? `Next premium ${dateIN(due)}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular-nums">{formatINR(p.premium_paise)}</p>
                    <p className="text-xs opacity-60">{label(FREQUENCIES, p.frequency)}</p>
                    <button className="text-xs underline opacity-70" onClick={() => void remove(p.id)}>
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <AddCard title="Add a policy">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
          <Field label="Type">
            <select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              {POLICY_KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Insurer">
            <input className={inputCls} value={f.insurer} onChange={(e) => setF({ ...f, insurer: e.target.value })} placeholder="LIC, HDFC Life, Star Health..." />
          </Field>
          <Field label="Policy number (optional)">
            <input className={inputCls} value={f.policy_no} onChange={(e) => setF({ ...f, policy_no: e.target.value })} />
          </Field>
          <Field label="Cover / sum assured (₹)">
            <input className={inputCls} inputMode="decimal" value={f.cover} onChange={(e) => setF({ ...f, cover: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Premium (₹)">
            <input className={inputCls} inputMode="decimal" value={f.premium} onChange={(e) => setF({ ...f, premium: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Pay every">
            <select className={inputCls} value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })}>
              {FREQUENCIES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Next premium due">
            <input type="date" className={inputCls} value={f.next_due} onChange={(e) => setF({ ...f, next_due: e.target.value })} />
          </Field>
          <Field label="Policy end date (optional)">
            <input type="date" className={inputCls} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          </Field>
          <Field label="Note (optional)">
            <input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
          <div className="sm:col-span-3">
            <button className={btnCls}>Add policy</button>
          </div>
        </form>
      </AddCard>

      <BulkUpload {...insuranceBulk()} onDone={() => void load()} />
    </div>
  );
}
