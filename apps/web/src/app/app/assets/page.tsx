"use client";

import { ASSET_KINDS, UNIT_KINDS, assetValue, formatINR, toPaise, type AssetKind } from "@kuberflow/core";
import { useCallback, useEffect, useState } from "react";
import AddCard from "@/components/add-card";
import BulkUpload from "@/components/bulk-upload";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { assetsBulk } from "@/lib/bulk";
import { db, today, userId } from "@/lib/db";
import { fetchCloses } from "@/lib/nav";

export interface Asset {
  id: string;
  kind: AssetKind;
  name: string;
  institution: string | null;
  invested_paise: number;
  current_value_paise: number | null;
  rate: number | null;
  start_date: string | null;
  maturity_date: string | null;
  note: string | null;
  closed: boolean;
  units: number | null;
  unit_price_paise: number | null;
  symbol: string | null;
}

const kindLabel = (k: string) => ASSET_KINDS.find(([x]) => x === k)?.[1] ?? k;
const dateIN = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function AssetsPage() {
  const [rows, setRows] = useState<Asset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const empty = { kind: "fd" as AssetKind, name: "", institution: "", invested: "", value: "", rate: "", start: "", maturity: "", note: "", units: "", price: "", symbol: "" };
  const [live, setLive] = useState<Record<string, { close: number; date: string }>>({});
  const [f, setF] = useState(empty);
  const t = today();

  const load = useCallback(async () => {
    const { data, error } = await db().from("assets").select("*").eq("closed", false).order("created_at");
    if (error) return setError(/does not exist|schema cache/i.test(error.message) ? "This page is being set up. Please try again in a few minutes." : error.message);
    const list = (data ?? []).map((a) => ({
      ...a,
      invested_paise: Number(a.invested_paise),
      current_value_paise: a.current_value_paise === null ? null : Number(a.current_value_paise),
      rate: a.rate === null ? null : Number(a.rate),
      units: a.units === null || a.units === undefined ? null : Number(a.units),
      unit_price_paise: a.unit_price_paise === null || a.unit_price_paise === undefined ? null : Number(a.unit_price_paise),
    })) as Asset[];
    setRows(list);
    // Latest NSE close for SGBs and listed bonds that have an NSE symbol.
    const withSymbol = new Map(list.filter((a) => a.symbol && a.units).map((a) => [a.id, a.symbol!.toUpperCase()]));
    if (withSymbol.size) setLive(await fetchCloses(withSymbol));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.name.trim() || !(Number(f.invested) > 0)) return setError("Please fill in a name and the amount invested.");
    if (UNIT_KINDS[f.kind] && f.price && !(Number(f.units) > 0)) return setError(`Please enter the quantity (${UNIT_KINDS[f.kind]}).`);
    const { error } = await db()
      .from("assets")
      .insert({
        user_id: await userId(),
        kind: f.kind,
        name: f.name.trim(),
        institution: f.institution.trim() || null,
        invested_paise: toPaise(f.invested),
        current_value_paise: f.value ? toPaise(f.value) : null,
        units: f.units ? Number(f.units) : null,
        unit_price_paise: f.price ? toPaise(f.price) : null,
        symbol: f.symbol.trim().toUpperCase() || null,
        rate: f.rate ? Number(f.rate) : null,
        start_date: f.start || null,
        maturity_date: f.maturity || null,
        note: f.note.trim() || null,
      });
    if (error) return setError(error.message);
    setF({ ...empty, kind: f.kind });
    await load();
  }

  async function updateValue(a: Asset) {
    if (a.units) {
      const v = window.prompt(`${a.name}: today's price per ${a.kind === "gold" || a.kind === "silver" ? "gram" : "unit"} (₹)`, a.unit_price_paise ? String(a.unit_price_paise / 100) : "");
      if (v === null) return;
      const { error } = await db()
        .from("assets")
        .update({ unit_price_paise: v.trim() ? toPaise(v.replace(/[₹,\s]/g, "")) : null, updated_at: new Date().toISOString() })
        .eq("id", a.id);
      if (error) return setError(error.message);
      return void (await load());
    }
    const v = window.prompt(`${a.name}: current value today (₹)`, a.current_value_paise !== null ? String(a.current_value_paise / 100) : "");
    if (v === null) return;
    const { error } = await db()
      .from("assets")
      .update({ current_value_paise: v.trim() ? toPaise(v.replace(/[₹,\s]/g, "")) : null, updated_at: new Date().toISOString() })
      .eq("id", a.id);
    if (error) return setError(error.message);
    await load();
  }

  async function close(a: Asset) {
    const { error } = await db().from("assets").update({ closed: true }).eq("id", a.id);
    if (error) return setError(error.message);
    await load();
  }

  // A live NSE price, when there is one, wins over the price saved by hand.
  const priced = (a: Asset): Asset => (live[a.id] ? { ...a, unit_price_paise: toPaise(live[a.id]!.close) } : a);
  const valued = (rows ?? []).map((a) => ({ a, ...assetValue(priced(a), t), nse: live[a.id] }));
  const total = valued.reduce((n, x) => n + x.value, 0);
  const invested = valued.reduce((n, x) => n + x.a.invested_paise, 0);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">FD, PPF, gold, property and more</h1>
      <p className="text-sm opacity-80">
        Investments outside your demat account: fixed and recurring deposits, PPF, EPF, NPS, Sukanya Samriddhi, gold, silver, SGBs, bonds and
        real estate. They count in your net worth on Goals.
      </p>
      <ErrorNote error={error} />
      {rows && (
        <Card title={`Total ${formatINR(total)}`} right={<span className="text-sm opacity-70">Invested {formatINR(invested)}</span>}>
          {rows.length === 0 && <p className="text-sm opacity-60">Nothing added yet.</p>}
          <ul className="divide-y divide-black/5 dark:divide-white/10">
            {valued.map(({ a, value, estimated, nse }) => {
              const matured = a.maturity_date && a.maturity_date <= t;
              return (
                <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {a.name} <span className="text-xs font-normal opacity-60">· {kindLabel(a.kind)}</span>
                    </p>
                    <p className="text-xs opacity-60">
                      {[
                        a.institution,
                        a.units ? `${a.units} ${a.kind === "gold" || a.kind === "silver" ? "g" : "units"}` : null,
                        nse ? `NSE ${a.symbol} ₹${nse.close} (${nse.date})` : a.units && a.unit_price_paise ? `₹${a.unit_price_paise / 100} each` : null,
                        a.rate !== null ? `${a.rate}%` : null,
                        a.maturity_date ? `${matured ? "Matured" : "Matures"} ${dateIN(a.maturity_date)}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular-nums">{formatINR(value)}</p>
                    <p className="text-xs opacity-60">{nse ? "NSE price" : estimated ? "estimate" : a.units ? "your price" : "your value"}</p>
                    <div className="mt-1 flex gap-2 text-xs">
                      {!nse && (
                        <button className="underline opacity-70" onClick={() => void updateValue(a)}>
                          {a.units ? "Update price" : "Update value"}
                        </button>
                      )}
                      <button className="underline opacity-70" onClick={() => void close(a)}>
                        {matured ? "Mark closed" : "Remove"}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <AddCard title="Add an investment">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
          <Field label="Type">
            <select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as AssetKind })}>
              {ASSET_KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Name">
            <input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="SBI FD 2026" />
          </Field>
          <Field label="Bank or institution (optional)">
            <input className={inputCls} value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} />
          </Field>
          <Field label="Amount invested (₹)">
            <input className={inputCls} inputMode="decimal" value={f.invested} onChange={(e) => setF({ ...f, invested: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          {UNIT_KINDS[f.kind] && (
            <>
              <Field label={`Quantity (${UNIT_KINDS[f.kind]})`}>
                <input className={inputCls} inputMode="decimal" value={f.units} onChange={(e) => setF({ ...f, units: e.target.value.replace(/[^\d.]/g, "") })} />
              </Field>
              <Field label={`Today's price per ${f.kind === "gold" || f.kind === "silver" ? "gram" : "unit"} (₹)`}>
                <input className={inputCls} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, "") })} />
              </Field>
              {(f.kind === "sgb" || f.kind === "bonds") && (
                <Field label="NSE symbol (optional, for auto price)">
                  <input className={`${inputCls} uppercase`} value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value })} placeholder="SGBAUG28V" />
                </Field>
              )}
            </>
          )}
          <Field label="Current value (₹, optional)">
            <input className={inputCls} inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Interest rate % (optional)">
            <input className={inputCls} inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Start date (optional)">
            <input type="date" className={inputCls} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          </Field>
          <Field label="Maturity date (optional)">
            <input type="date" className={inputCls} value={f.maturity} onChange={(e) => setF({ ...f, maturity: e.target.value })} />
          </Field>
          <Field label="Note (optional)">
            <input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
          <div className="sm:col-span-3">
            <button className={btnCls}>Add</button>
          </div>
        </form>
        <p className="mt-2 text-xs opacity-60">
          For an FD, add the rate and start date and leave Current value empty: KuberFloww estimates the interest (compounded every quarter). For
          gold and silver, enter grams and today&apos;s price per gram. For an SGB or listed bond, add its NSE symbol and the price comes from the
          latest NSE close (2.5% SGB interest is paid to your bank, so add it as income). For PPF, EPF, NPS and property, update the value now
          and then; put a home loan on the Loans page so net worth subtracts it.
        </p>
      </AddCard>

      <BulkUpload {...assetsBulk()} onDone={() => void load()} />
    </div>
  );
}
