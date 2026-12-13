"use client";

import type { Nav } from "@kuberflow/core";

/** Latest NAVs for mutual fund ISINs (keys that look like INF...). Empty on any error. */
export async function fetchNavs(keys: string[]): Promise<Record<string, Nav>> {
  const isins = [...new Set(keys.filter((k) => /^INF[A-Z0-9]{9}$/.test(k)))];
  if (!isins.length) return {};
  try {
    const res = await fetch("/api/nav", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isins }) });
    if (!res.ok) return {};
    return (await res.json()) as Record<string, Nav>;
  } catch {
    return {};
  }
}

/**
 * Latest NSE closing prices for shares. `keys` maps the app's holding key (ISIN or symbol) to the broker symbol.
 * Returns prices by holding key. Empty on any error.
 */
export async function fetchCloses(keys: Map<string, string>): Promise<Record<string, { close: number; date: string }>> {
  const pairs = [...keys].filter(([k]) => !/^INF[A-Z0-9]{9}$/.test(k));
  if (!pairs.length) return {};
  try {
    const res = await fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: [...new Set(pairs.map(([, s]) => s))] }),
    });
    if (!res.ok) return {};
    const bySymbol = (await res.json()) as Record<string, { close: number; date: string }>;
    const out: Record<string, { close: number; date: string }> = {};
    for (const [k, s] of pairs) if (bySymbol[s]) out[k] = bySymbol[s];
    return out;
  } catch {
    return {};
  }
}

/** Holding key (ISIN or symbol) to the shortest broker symbol seen, since some brokers write company names. */
export function eqSymbols(trades: { segment: string; isin: string | null; symbol: string }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const t of trades) {
    if (t.segment !== "EQ") continue;
    const k = t.isin || t.symbol;
    if (!m.has(k) || t.symbol.length < m.get(k)!.length) m.set(k, t.symbol);
  }
  return m;
}
