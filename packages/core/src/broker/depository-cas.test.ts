import { describe, expect, it } from "vitest";
import { parseDepositoryCas } from "./depository-cas";

const nsdl = `NSDL Consolidated Account Statement
Statement for the period from 01-Nov-2026 to 30-Nov-2026
NSDL Demat Account
ISIN Security Current Bal. Market Price Value
INE009A01021 INFOSYS LIMITED EQ 10.000 1,204.00 12,040.00
CDSL Demat Account
INE002A01018 RELIANCE INDUSTRIES LTD 5 1,284.70 6,423.50
INE009A01021 INFOSYS LIMITED EQ 2.000 1,204.00 2,408.00
Mutual Fund Folios (F)
ISIN UCC Scheme Folio No. Closing Bal. NAV Cumulative Amount Invested Valuation Unrealised P/L
INF879O01027 MFPPFAS PARAG PARIKH FLEXI CAP FUND DIRECT GROWTH 12345678/90 123.456 85.1234 9,000.00 10,508.86 1,508.86`.split("\n");

describe("parseDepositoryCas", () => {
  const r = parseDepositoryCas(nsdl);
  it("reads the source and date", () => {
    expect(r.source).toBe("nsdl");
    expect(r.asOn).toBe("2026-11-30");
  });
  it("reads shares and funds, adding up the same ISIN across accounts", () => {
    const infy = r.holdings.find((h) => h.isin === "INE009A01021")!;
    expect(infy).toMatchObject({ kind: "EQ", qty: 12, value: 14_448 });
    expect(r.holdings.find((h) => h.isin === "INE002A01018")).toMatchObject({ qty: 5, value: 6_423.5 });
    const mf = r.holdings.find((h) => h.kind === "MF")!;
    expect(mf).toMatchObject({ qty: 123.456, price: 85.1234, value: 10_508.86 });
    expect(mf.name).toContain("PARAG PARIKH");
  });
});
