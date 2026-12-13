/** Key dates for a salaried investor in India, per financial year (April to March). */
export interface DateReminder {
  date: string;
  title: string;
  detail: string;
}

export function taxCalendar(fyStart: number): DateReminder[] {
  const y = fyStart;
  const n = fyStart + 1;
  const adv = (date: string, pct: number): DateReminder => ({
    date,
    title: `Advance tax: ${pct}% due`,
    detail: "Needed if tax after TDS is ₹10,000 or more (common with trading gains or dividends).",
  });
  return [
    adv(`${y}-06-15`, 15),
    { date: `${y}-07-31`, title: "ITR due date (ITR-1, ITR-2)", detail: `Return for FY ${y - 1}-${String(y % 100).padStart(2, "0")}.` },
    { date: `${y}-08-31`, title: "ITR due date (ITR-3, F&O/intraday)", detail: `Return for FY ${y - 1}-${String(y % 100).padStart(2, "0")}, no audit.` },
    adv(`${y}-09-15`, 45),
    adv(`${y}-12-15`, 75),
    { date: `${n}-01-31`, title: "Investment proofs to employer", detail: "Most employers ask for 80C/80D/HRA proofs around January." },
    adv(`${n}-03-15`, 100),
    { date: `${n}-03-31`, title: "Last day of the financial year", detail: "Last day for tax-saving investments and tax loss harvesting this year." },
  ];
}

/** Reminders from today up to `days` ahead, soonest first. */
export function upcoming(reminders: DateReminder[], today: string, days = 30): DateReminder[] {
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + days);
  const last = end.toISOString().slice(0, 10);
  return reminders.filter((r) => r.date >= today && r.date <= last).sort((a, b) => a.date.localeCompare(b.date));
}
