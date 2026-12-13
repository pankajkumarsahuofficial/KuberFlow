import { describe, expect, it } from "vitest";
import { deductibleCharges, estimateCharges, isOption } from "./charges";

const t = (o: Partial<Parameters<typeof estimateCharges>[0][number]>) => ({
  symbol: "INFY", date: "2026-05-01", side: "BUY" as const, qty: 10, price: 1000, segment: "EQ" as const, broker: "groww", ...o,
});

describe("estimateCharges", () => {
  it("splits delivery and intraday and applies STT", () => {
    const c = estimateCharges([
      t({}),
      t({ date: "2026-05-02", side: "SELL" }),
      t({ symbol: "TCS", date: "2026-05-03" }),
      t({ symbol: "TCS", date: "2026-05-03", side: "SELL", price: 1010 }),
    ]);
    expect(c.DELIVERY.stt).toBe(20); // 0.1% on 10k buy + 10k sell
    expect(c.DELIVERY.dp).toBe(20);
    expect(c.INTRADAY.stt).toBe(2.53); // 0.025% on 10,100 sell
    expect(c.INTRADAY.brokerage).toBe(20.1); // 0.1% of each side, under the ₹20 cap
    expect(deductibleCharges(c.DELIVERY, "DELIVERY")).toBe(c.DELIVERY.total - 20);
  });

  it("detects options and charges STT on the sell premium", () => {
    expect(isOption("NIFTY26APR22000CE")).toBe(true);
    expect(isOption("NIFTY26APRFUT")).toBe(false);
    const c = estimateCharges([t({ symbol: "NIFTY26APR22000CE", segment: "FO", side: "SELL", qty: 75, price: 100 })]);
    expect(c.OPTIONS.stt).toBe(11.25);
  });
});
