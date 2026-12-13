/** AMFI daily NAV file (portal.amfiindia.com/spages/NAVAll.txt), semicolon separated: code;isin;isin;name;[plan;option;]nav;date */
export interface Nav {
  nav: number;
  date: string;
  scheme: string;
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

/** Returns NAVs by ISIN for the ISINs asked for (both payout/growth and reinvestment ISINs match). */
export function parseNavAll(text: string, want?: Set<string>): Map<string, Nav> {
  const out = new Map<string, Nav>();
  for (const line of text.split(/\r?\n/)) {
    const p = line.split(";");
    if (p.length < 6) continue;
    // NAV and date are always the last two columns (newer files add Plan and Option before them).
    const nav = Number(p[p.length - 2]);
    const m = p[p.length - 1]!.trim().match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
    if (!(nav > 0) || !m) continue;
    const date = `${m[3]}-${MONTHS[m[2]!.toLowerCase()]}-${m[1]}`;
    for (const isin of [p[1], p[2]]) {
      const i = isin?.trim().toUpperCase();
      if (i && /^IN[A-Z0-9]{10}$/.test(i) && (!want || want.has(i))) out.set(i, { nav, date, scheme: p[3]!.trim() });
    }
  }
  return out;
}
