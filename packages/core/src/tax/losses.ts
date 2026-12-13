import type { BroughtForward } from "./compute";

export type LossKind = keyof Required<BroughtForward>;

export const LOSS_KINDS: [LossKind, string, number][] = [
  ["stcl", "Short-term capital loss", 8],
  ["ltcl", "Long-term capital loss", 8],
  ["nonSpeculative", "F&O / business loss (non-speculative)", 8],
  ["speculative", "Intraday loss (speculative)", 4],
];

const fyLabel = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, "0")}`;

/** Last financial year in which a loss from `lossFy` ("2022-23") can still be set off. */
export function lastUseFy(lossFy: string, kind: LossKind): string {
  const years = LOSS_KINDS.find(([k]) => k === kind)![2];
  return fyLabel(Number(lossFy.slice(0, 4)) + years);
}

export interface LossEntry {
  fy: string;
  kind: LossKind;
  amount: number;
}

/**
 * Sums losses that are still alive in `fy` (from earlier years, not expired).
 * Oldest losses are used first, so they are listed first.
 */
export function broughtForwardFor(entries: LossEntry[], fy: string): { total: Required<BroughtForward>; live: LossEntry[]; expired: LossEntry[] } {
  const total: Required<BroughtForward> = { stcl: 0, ltcl: 0, speculative: 0, nonSpeculative: 0 };
  const live: LossEntry[] = [];
  const expired: LossEntry[] = [];
  for (const e of [...entries].sort((a, b) => a.fy.localeCompare(b.fy))) {
    if (e.fy >= fy) continue;
    if (lastUseFy(e.fy, e.kind) < fy) expired.push(e);
    else {
      live.push(e);
      total[e.kind] += e.amount;
    }
  }
  return { total, live, expired };
}
