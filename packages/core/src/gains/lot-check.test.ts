import { describe, expect, it } from "vitest";
import { checkLots, type HeldRow } from "./lot-check";

const lot = (symbol: string, qty: number) => ({ symbol, qty, price: 10, buyDate: "2026-04-10" });
const row = (isin: string, qty: number, kind = "MF", value = 100): HeldRow => ({ isin, name: `${isin} name`, kind, qty, value });
const check = (lots: ReturnType<typeof lot>[], held: HeldRow[]) => checkLots(lots, held, (s) => s.startsWith("INF"), (s) => s);

describe("checkLots", () => {
  it("leaves out a fund with only part of its purchases", () => {
    const r = check([lot("INF1", 957.48), lot("INF2", 38.69)], [row("INF1", 2971.63), row("INF2", 38.69)]);
    expect(r.usable.map((l) => l.symbol)).toEqual(["INF2"]);
    expect(r.incomplete).toEqual([{ symbol: "INF1", name: "INF1", have: 957.48, want: 2971.63 }]);
  });

  it("allows rounded units and adds up the same share held at two brokers", () => {
    expect(check([lot("INF1", 2.51)], [row("INF1", 2.507)]).incomplete).toEqual([]);
    expect(check([lot("INE1", 30)], [row("INE1", 10, "EQ"), row("INE1", 20, "EQ")]).incomplete).toEqual([]);
  });

  it("leaves out a share that no statement lists, and one with no purchases at all", () => {
    const r = check([lot("INE1", 2)], [row("INE9", 5, "EQ")]);
    expect(r.usable).toEqual([]);
    expect(r.incomplete.map((i) => [i.symbol, i.have, i.want])).toEqual([["INE1", 2, 0], ["INE9", 0, 5]]);
  });

  it("uses all lots when there is no statement of that kind", () => {
    expect(check([lot("INE1", 2), lot("INF1", 3)], [row("INF1", 3)]).usable).toHaveLength(2);
    expect(check([lot("INE1", 2)], []).usable).toHaveLength(1);
  });

  it("ignores dust left after a full sale", () => {
    expect(check([lot("INF1", 0.003)], [row("INF2", 1)]).incomplete.map((i) => i.symbol)).toEqual(["INF2"]);
  });
});
