import { describe, expect, it } from "vitest";
import { splitBookings, type ShareEntry } from "./split-bookings";

const t = (side: "BUY" | "SELL", date: string, qty: number, price: number): ShareEntry => ({ segment: "EQ", symbol: "TEST", isin: "INE000A01020", date, side, qty, price });
const day = "2025-01-31";
const real = [t("BUY", "2023-07-14", 10, 215), t("BUY", "2023-08-09", 10, 199.5), t("BUY", "2023-08-10", 10, 200), t("BUY", "2024-05-13", 6, 414.5)];
const booked = [
  t("SELL", day, 5, 400), t("SELL", day, 5, 399), t("SELL", day, 5, 430), t("SELL", day, 3, 829),
  t("BUY", day, 10, 215), t("BUY", day, 10, 199.5), t("BUY", day, 10, 200),
];

describe("splitBookings", () => {
  it("finds every booking entry of a split and no real trade", () => {
    const later = [t("BUY", "2025-02-06", 4, 505), t("SELL", "2025-05-09", 40, 333)];
    const sameDay = t("BUY", day, 2, 210);
    const all = [...real, ...booked, sameDay, ...later];
    const found = splitBookings(all, all);
    expect(found).toHaveLength(7);
    expect(new Set(found)).toEqual(new Set(booked));
  });
  it("leaves a real sale at twice the cost, and entries whose older purchase is not saved", () => {
    expect(splitBookings([t("SELL", day, 5, 400)], real)).toEqual([]);
    expect(splitBookings([t("SELL", day, 5, 400), t("BUY", day, 3, 398)], real)).toEqual([]);
    expect(splitBookings(booked, [])).toEqual([]);
  });
});
