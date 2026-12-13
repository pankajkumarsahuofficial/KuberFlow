import { describe, expect, it } from "vitest";
import { broughtForwardFor, lastUseFy } from "./losses";

describe("loss expiry", () => {
  it("allows 8 years for capital and F&O, 4 for intraday", () => {
    expect(lastUseFy("2022-23", "stcl")).toBe("2030-31");
    expect(lastUseFy("2022-23", "speculative")).toBe("2026-27");
  });

  it("totals live losses and lists expired ones", () => {
    const r = broughtForwardFor(
      [
        { fy: "2021-22", kind: "speculative", amount: 10_000 },
        { fy: "2023-24", kind: "stcl", amount: 50_000 },
        { fy: "2024-25", kind: "stcl", amount: 20_000 },
        { fy: "2026-27", kind: "ltcl", amount: 99_000 },
      ],
      "2026-27",
    );
    expect(r.total).toEqual({ stcl: 70_000, ltcl: 0, speculative: 0, nonSpeculative: 0 });
    expect(r.expired.map((e) => e.fy)).toEqual(["2021-22"]);
  });
});
