type Cell = string | number | null | undefined;

/** Yearly totals of one gains report from a broker, before charges. */
export interface GainsTotals {
  broker: "upstox" | "groww";
  kind: "shares" | "funds" | "fno";
  intraday: number;
  short: number;
  long: number;
  fno: number;
  /** Lots without a date or cost, which the broker itself could not put under a head. */
  unclear: number;
}

const text = (c: Cell) => (c === null || c === undefined ? "" : String(c).trim());
const low = (c: Cell) => text(c).toLowerCase();
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Adds up columns under a header row, for every row that has a date in `dateCol`. */
function sumUnder(table: Cell[][], dateCol: string, cols: string[]): number[] | null {
  const at = table.findIndex((r) => r.some((c) => low(c) === dateCol) && cols.every((h) => r.some((c) => low(c) === h)));
  if (at < 0) return null;
  const head = table[at]!.map(low);
  const d = head.indexOf(dateCol);
  const out = cols.map(() => 0);
  // A date is text like 2026-04-20 or an Excel day number; a "Total" row has neither.
  for (const r of table.slice(at + 1)) if (/\d/.test(text(r[d]))) cols.forEach((h, i) => (out[i]! += Number(r[head.indexOf(h)]) || 0));
  return out.map(r2);
}

const labelled = (table: Cell[][], label: string) => {
  const r = table.find((x) => low(x[0]) === label);
  return r ? Number(r[1]) || 0 : null;
};

/**
 * Reads the yearly totals from a broker's own gains report: Upstox tax report or the tax P&L that the Upstox login saves,
 * Groww capital gains for shares or funds, Groww F&O report. The report is recognised by its contents. Empty when it is something else.
 */
export function readGainsTotals(sheets: Record<string, Cell[][]>): GainsTotals[] {
  const none = { intraday: 0, short: 0, long: 0, fno: 0, unclear: 0 };
  const names = Object.keys(sheets);
  const first = sheets[names[0]!] ?? [];

  if (sheets.Equities) {
    const eq = sumUnder(sheets.Equities, "sell date", ["short term", "long term", "speculation"]) ?? [0, 0, 0];
    const fno = sheets["Future & Options"] ? (sumUnder(sheets["Future & Options"], "sell date", ["total pl"]) ?? [0]) : [0];
    return [
      { ...none, broker: "upstox", kind: "shares", short: eq[0]!, long: eq[1]!, intraday: eq[2]! },
      { ...none, broker: "upstox", kind: "fno", fno: fno[0]! },
    ];
  }

  if (sheets.Trades && low(sheets.Trades[0]?.[0]) === "type") {
    const rows = sheets.Trades.slice(1);
    const sum = (kind: string) => r2(rows.filter((r) => low(r[0]) === kind).reduce((n, r) => n + (Number(r[8]) || 0), 0));
    return [
      { ...none, broker: "upstox", kind: "shares", intraday: sum("intraday"), short: sum("short term"), long: sum("long term"), unclear: rows.filter((r) => /^check/.test(low(r[0]))).length },
      { ...none, broker: "upstox", kind: "fno", fno: sum("f&o") },
    ];
  }

  const funds = sumUnder(first, "redeem date", ["short term-capital gain", "long term-capital gain"]);
  if (funds) return [{ ...none, broker: "groww", kind: "funds", short: funds[0]!, long: funds[1]! }];

  const intraday = labelled(first, "intraday p&l");
  const short = labelled(first, "short term p&l");
  const long = labelled(first, "long term p&l");
  if (intraday !== null && short !== null && long !== null)
    return [{ ...none, broker: "groww", kind: "shares", intraday: r2(intraday), short: r2(short), long: r2(long) }];

  if (first.slice(0, 8).some((r) => /tax statement for f&o/i.test(text(r[0])))) return [{ ...none, broker: "groww", kind: "fno", fno: r2(labelled(first, "total") ?? 0) }];
  return [];
}
