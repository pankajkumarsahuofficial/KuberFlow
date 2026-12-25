import type { OpenLot } from "./fifo";

/** What the latest statements say is held, one row per holding and broker. */
export interface HeldRow {
  isin: string;
  name: string;
  kind: string;
  qty: number;
  value: number;
}

export interface LotCheck {
  /** Lots of holdings whose full purchase history is known. */
  usable: OpenLot[];
  /** Holdings where the saved purchases and the statement disagree. `want` is 0 when no statement lists it. */
  incomplete: { symbol: string; name: string; have: number; want: number }[];
}

/** Rounded units in trade files leave tiny remainders after a full sale. */
const DUST = 0.01;

/**
 * A sale takes the oldest units first, so a gain or loss worked out from part of the purchases can even have the
 * wrong sign. Only holdings whose quantity agrees with the statements may be used for sale ideas. Shares and funds
 * are checked separately: without any statement of that kind there is nothing to compare with, and all lots count.
 */
export function checkLots(lots: OpenLot[], held: HeldRow[], isMf: (symbol: string) => boolean, nameOf: (symbol: string) => string): LotCheck {
  const have = new Map<string, number>();
  for (const l of lots) have.set(l.symbol, (have.get(l.symbol) ?? 0) + l.qty);
  const rows = held.filter((h) => h.qty > 0 && h.value > 0);
  const want = new Map<string, { qty: number; name: string }>();
  for (const h of rows) {
    const key = have.has(h.isin) ? h.isin : have.has(h.name) ? h.name : h.isin || h.name;
    want.set(key, { qty: (want.get(key)?.qty ?? 0) + h.qty, name: h.name });
  }
  const covered = { mf: rows.some((h) => h.kind === "MF"), other: rows.some((h) => h.kind !== "MF") };

  const ok = new Set<string>();
  const incomplete: LotCheck["incomplete"] = [];
  for (const [symbol, qty] of have) {
    const w = want.get(symbol);
    if (qty < DUST && !w) continue;
    if (w ? Math.abs(w.qty - qty) <= Math.max(DUST, w.qty * 0.001) : !(isMf(symbol) ? covered.mf : covered.other)) ok.add(symbol);
    else incomplete.push({ symbol, name: nameOf(symbol), have: qty, want: w?.qty ?? 0 });
  }
  for (const [symbol, w] of want) if (!have.has(symbol)) incomplete.push({ symbol, name: w.name, have: 0, want: w.qty });
  return { usable: lots.filter((l) => ok.has(l.symbol)), incomplete };
}
