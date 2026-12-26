"use client";

import { markDuplicates } from "@kuberflow/core";
import { useState } from "react";
import AddCard from "@/components/add-card";
import { ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { BROKER_CHOICES, SEGMENTS } from "@/lib/bulk";
import { db, listTrades, today, userId } from "@/lib/db";

/** Add one trade by hand (or a holding you already own, as a Buy on its purchase date). */
export default function TradeEntry({ onAdded }: { onAdded: () => void }) {
  const empty = { date: today(), broker: "zerodha", segment: "EQ", symbol: "", isin: "", side: "BUY", qty: "", price: "" };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof empty, v: string) => setF((o) => ({ ...o, [k]: v }));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const qty = Number(f.qty);
    const price = Number(f.price);
    if (!f.symbol.trim() || !(qty > 0) || !(price > 0)) return setError("Please fill in symbol, quantity and price.");
    setBusy(true);
    try {
      const row = {
        date: f.date,
        symbol: f.symbol.trim().toUpperCase(),
        isin: f.isin.trim().toUpperCase() || null,
        side: f.side,
        qty,
        price,
        tradeId: "",
      };
      const saved = (await listTrades()).map((t) => ({ broker: t.broker, tradeId: t.broker_trade_id, date: t.trade_date, symbol: t.symbol, isin: t.isin, side: t.side, qty: t.qty, price: t.price }));
      if (markDuplicates([row], saved, f.broker)[0]!.duplicate) throw new Error("This trade is already saved.");
      const { error } = await db().from("trades").insert({
        user_id: await userId(),
        broker: f.broker,
        segment: f.segment,
        symbol: row.symbol,
        isin: row.isin,
        trade_date: f.date,
        side: f.side,
        qty,
        price,
      });
      if (error) throw new Error(error.message);
      setMsg(`Saved: ${f.side === "BUY" ? "bought" : "sold"} ${qty} ${row.symbol}.`);
      onAdded();
      setF({ ...empty, date: f.date, broker: f.broker, segment: f.segment });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AddCard title="Add a trade by hand">
      <p className="text-sm opacity-80">For a share or fund you already hold, add it as a Buy on the date you bought it.</p>
      <form onSubmit={add} className="mt-3 grid gap-3 sm:grid-cols-4">
        <Field label="Date">
          <input type="date" className={inputCls} value={f.date} onChange={(e) => set("date", e.target.value)} required />
        </Field>
        <Field label="Broker">
          <select className={inputCls} value={f.broker} onChange={(e) => set("broker", e.target.value)}>
            {BROKER_CHOICES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Type">
          <select className={inputCls} value={f.segment} onChange={(e) => set("segment", e.target.value)}>
            {SEGMENTS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Buy or sell">
          <select className={inputCls} value={f.side} onChange={(e) => set("side", e.target.value)}>
            <option value="BUY">Buy</option>
            <option value="SELL">Sell</option>
          </select>
        </Field>
        <Field label="Symbol or fund name">
          <input className={`${inputCls} uppercase`} value={f.symbol} onChange={(e) => set("symbol", e.target.value)} placeholder="INFY" />
        </Field>
        <Field label="ISIN (optional)">
          <input className={`${inputCls} uppercase`} value={f.isin} onChange={(e) => set("isin", e.target.value)} placeholder="INE009A01021" />
        </Field>
        <Field label="Quantity or units">
          <input className={inputCls} inputMode="decimal" value={f.qty} onChange={(e) => set("qty", e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        <Field label="Price or NAV (₹)">
          <input className={inputCls} inputMode="decimal" value={f.price} onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        <div className="flex items-end sm:col-span-4">
          <button className={btnCls} disabled={busy}>
            Save trade
          </button>
          {msg && <span className="ml-3 text-sm text-emerald-700 dark:text-emerald-400">{msg}</span>}
        </div>
      </form>
      <ErrorNote error={error} />
    </AddCard>
  );
}
