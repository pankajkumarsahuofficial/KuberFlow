/** Other investments and insurance: value estimates and due dates. Amounts in paise. */

export type AssetKind = "fd" | "rd" | "ppf" | "epf" | "nps" | "ssy" | "gold" | "silver" | "sgb" | "bonds" | "property" | "other";

export const ASSET_KINDS: [AssetKind, string][] = [
  ["fd", "Fixed deposit"],
  ["rd", "Recurring deposit"],
  ["ppf", "PPF"],
  ["epf", "EPF / PF"],
  ["nps", "NPS"],
  ["ssy", "Sukanya Samriddhi"],
  ["gold", "Gold (physical / digital)"],
  ["silver", "Silver (physical / digital)"],
  ["sgb", "Sovereign gold bond (SGB)"],
  ["bonds", "Bonds / debentures"],
  ["property", "Real estate / home"],
  ["other", "Other"],
];

export interface AssetLike {
  kind: AssetKind;
  invested_paise: number;
  current_value_paise: number | null;
  rate: number | null;
  start_date: string | null;
  maturity_date: string | null;
  units?: number | null;
  unit_price_paise?: number | null;
}

/** Kinds held as a quantity (grams or units) with a price per unit. */
export const UNIT_KINDS: Partial<Record<AssetKind, string>> = { gold: "grams", silver: "grams", sgb: "units (1 unit = 1 gram)", bonds: "units" };

const days = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

/**
 * Value on a date. Uses the value the user entered when there is one. For an FD with a rate and start
 * date, estimates interest compounded every quarter (the usual bank practice), up to maturity.
 * Other kinds without a value are shown at the amount invested.
 */
export function assetValue(a: AssetLike, on: string): { value: number; estimated: boolean } {
  if (a.current_value_paise !== null && a.current_value_paise !== undefined) return { value: Number(a.current_value_paise), estimated: false };
  if (a.units && a.unit_price_paise) return { value: Math.round(Number(a.units) * Number(a.unit_price_paise)), estimated: false };
  if (a.kind === "fd" && a.rate && a.start_date) {
    const end = a.maturity_date && a.maturity_date < on ? a.maturity_date : on;
    const years = Math.max(0, days(a.start_date, end) / 365);
    return { value: Math.round(Number(a.invested_paise) * Math.pow(1 + Number(a.rate) / 400, 4 * years)), estimated: true };
  }
  return { value: Number(a.invested_paise), estimated: a.kind !== "property" && a.kind !== "other" };
}

/** Interest an FD earns between two dates (both included), compounded every quarter. 0 without a rate and start date. */
export function fdInterest(a: AssetLike, from: string, to: string): number {
  if (a.kind !== "fd" || !a.rate || !a.start_date) return 0;
  const before = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const at = (on: string) => (on < a.start_date! ? Number(a.invested_paise) : assetValue({ ...a, current_value_paise: null, units: null }, on).value);
  return at(to) - at(before);
}

export type PremiumFrequency = "monthly" | "quarterly" | "half_yearly" | "yearly" | "single";

const MONTHS: Record<PremiumFrequency, number> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12, single: 0 };

/** The next premium date on or after `on`, rolling a past due date forward by the frequency. */
export function nextPremiumDate(due: string | null, frequency: PremiumFrequency, on: string): string | null {
  if (!due) return null;
  const step = MONTHS[frequency];
  if (!step) return due >= on ? due : null;
  const [y, m, d] = due.split("-").map(Number) as [number, number, number];
  for (let k = 0; k < 1200; k++) {
    const total = m - 1 + k * step;
    const yy = y + Math.floor(total / 12);
    const mm = (total % 12) + 1;
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const iso = `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
    if (iso >= on) return iso;
  }
  return null;
}

/** Yearly premium, for budgeting. */
export const yearlyPremium = (premium: number, frequency: PremiumFrequency) =>
  frequency === "single" ? 0 : premium * (12 / MONTHS[frequency]);
