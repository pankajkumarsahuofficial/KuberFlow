/** Money is stored as integer paise everywhere; rupees only at the edges (input and display). */
export const toPaise = (rupees: number | string): number => Math.round(Number(rupees) * 100);
export const fromPaise = (paise: number): number => paise / 100;

const fmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const fmt0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function formatINR(paise: number, opts: { decimals?: boolean } = {}): string {
  return (opts.decimals ? fmt : fmt0).format(paise / 100);
}

/** First day of the month for an ISO date, e.g. "2026-12-13" -> "2026-12-01". */
export const monthStart = (isoDate: string): string => `${isoDate.slice(0, 7)}-01`;
