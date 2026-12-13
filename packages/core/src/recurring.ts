export type Frequency = "daily" | "weekly" | "monthly" | "yearly";

function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Next occurrence after `iso`. Monthly/yearly keep the day, clamped to month end (31 Jan -> 28/29 Feb). */
export function nextDate(iso: string, freq: Frequency, anchorDay?: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  if (freq === "daily" || freq === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d + (freq === "daily" ? 1 : 7)));
    return t.toISOString().slice(0, 10);
  }
  const day = anchorDay ?? d;
  let ny = y;
  let nm = m + (freq === "monthly" ? 1 : 12);
  while (nm > 12) {
    nm -= 12;
    ny += 1;
  }
  const nd = Math.min(day, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

/**
 * Dates from `from` up to and including `today` on which a recurring rule falls due,
 * plus the rule's next date after them. Capped to avoid runaway loops.
 */
export function dueDates(from: string, freq: Frequency, today: string, max = 60) {
  const anchor = Number(from.slice(8, 10));
  const dates: string[] = [];
  let d = from;
  while (d <= today && dates.length < max) {
    dates.push(d);
    d = nextDate(d, freq, anchor);
  }
  return { dates, next: d };
}
