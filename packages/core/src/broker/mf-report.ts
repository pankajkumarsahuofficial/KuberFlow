import { parseIndianDate } from "../bank-csv";
import { isDebtFund, type CasResult, type CasTxn } from "./cas";

/**
 * Mutual fund transaction reports in Excel/CSV, such as Groww's "Mutual Funds > Reports" transaction
 * statement or any AMC/registrar export. Columns are found by their names, so small layout changes
 * between apps still work. ISIN is optional; without it the scheme name is used (see matchSchemeIsin).
 */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const num = (s: string | undefined) => {
  if (!s) return NaN;
  const t = s.replace(/[₹,\s]/g, "");
  const neg = /^\(.*\)$/.test(t) || t.startsWith("-");
  const n = Number(t.replace(/[()-]/g, ""));
  return neg ? -n : n;
};
const col = (h: string[], words: RegExp, not?: RegExp) => h.findIndex((c) => words.test(c) && !(not && not.test(c)));

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function parseMfReport(table: string[][]): CasResult & { found: boolean } {
  for (let hi = 0; hi < Math.min(table.length, 40); hi++) {
    const h = table[hi]!.map(norm);
    const c = {
      scheme: col(h, /\b(scheme|fund)( name)?\b/, /\b(type|category|house|amc|code|isin)\b/),
      isin: col(h, /\bisin\b/),
      date: col(h, /\bdate\b/, /\b(nav date|settle|allot)/),
      type: col(h, /\b(transaction|txn|order)? ?type\b|\bdescription\b|\bnarration\b|\bside\b/),
      units: col(h, /\bunits?\b|\bquantity\b|\bqty\b/, /\b(balance|total|cumulative)\b/),
      nav: col(h, /\bnav\b|\bprice\b/, /\bdate\b/),
      amount: col(h, /\bamount\b|\bvalue\b/, /\b(current|market)\b/),
    };
    if (c.scheme < 0 || c.date < 0 || c.units < 0 || (c.nav < 0 && c.amount < 0)) continue;
    const txns: CasTxn[] = [];
    const schemes = new Map<string, { isin: string; scheme: string; debt: boolean }>();
    const seen = new Map<string, number>();
    let skipped = 0;
    for (const r of table.slice(hi + 1)) {
      const scheme = (r[c.scheme] ?? "").trim();
      const date = parseIndianDate(r[c.date] ?? "");
      const u = num(r[c.units]);
      if (!scheme || !date || !Number.isFinite(u) || u === 0) {
        if (r.some((x) => x.trim())) skipped++;
        continue;
      }
      const amt = Math.abs(num(r[c.amount]));
      let nav = c.nav >= 0 ? num(r[c.nav]) : NaN;
      if (!(nav > 0) && amt > 0) nav = Math.round((amt / Math.abs(u)) * 10000) / 10000;
      if (!(nav > 0)) {
        skipped++;
        continue;
      }
      const desc = c.type >= 0 ? (r[c.type] ?? "").trim() : "";
      const side = u < 0 || /redeem|redemption|sell|sold|switch[- ]?out|withdraw|swp|stp[- ]?out/i.test(desc) ? "SELL" : "BUY";
      const isinRaw = c.isin >= 0 ? (r[c.isin] ?? "").trim().toUpperCase() : "";
      const isin = /^IN[A-Z0-9]{10}$/.test(isinRaw) ? isinRaw : "";
      const units = Math.abs(u);
      let tradeId = "mf" + hash([isin || norm(scheme), date, side, units.toFixed(4), nav.toFixed(4)].join("|"));
      const n = seen.get(tradeId) ?? 0;
      seen.set(tradeId, n + 1);
      if (n) tradeId += `#${n}`;
      const key = isin || scheme;
      if (!schemes.has(key)) schemes.set(key, { isin, scheme, debt: isDebtFund(scheme) });
      txns.push({ isin, scheme, date, description: desc, side, amount: amt > 0 ? amt : Math.round(units * nav * 100) / 100, units, nav, tradeId });
    }
    return { txns, schemes: [...schemes.values()], skipped, found: true };
  }
  return { txns: [], schemes: [], skipped: 0, found: false };
}

/** Words that don't help tell schemes apart. */
const NOISE = new Set(["fund", "plan", "option", "scheme", "the", "of", "and", "mutual", "mf", "an", "open", "ended"]);
const tokens = (s: string) =>
  new Set(
    norm(s.replace(/\bidcw\b|\bdividend\b/gi, " idcw ").replace(/\bgrowth\b/gi, " growth "))
      .split(" ")
      .filter((w) => w && !NOISE.has(w)),
  );

/**
 * Finds the ISIN for a scheme name (like Groww's "Parag Parikh Flexi Cap Fund Direct Growth") in the
 * AMFI list. Plan (direct/regular) and option (growth/IDCW) must agree. Returns "" when unsure.
 */
export function matchSchemeIsin(name: string, list: { isin: string; scheme: string }[]): string {
  const a = tokens(name);
  const must = ["direct", "regular", "growth", "idcw"].filter((w) => a.has(w));
  let best = { score: 0, isin: "", tie: false };
  for (const s of list) {
    const b = tokens(s.scheme);
    if (must.some((w) => !b.has(w))) continue;
    if ((a.has("direct") || a.has("regular")) && b.has(a.has("direct") ? "regular" : "direct")) continue;
    let common = 0;
    for (const w of a) if (b.has(w)) common++;
    const score = common / (a.size + b.size - common);
    if (score > best.score + 1e-9) best = { score, isin: s.isin, tie: false };
    else if (Math.abs(score - best.score) < 1e-9 && s.isin !== best.isin) best.tie = true;
  }
  return best.score >= 0.6 && !best.tie ? best.isin : "";
}

/** All growth/payout ISINs with their AMFI scheme names, from NAVAll.txt. */
export function amfiSchemes(text: string): { isin: string; scheme: string }[] {
  const out: { isin: string; scheme: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.split(";");
    if (p.length < 6) continue;
    // Newer files split the name into name;plan;option before NAV and date.
    const scheme = p.slice(3, p.length - 2).map((x) => x.trim()).filter(Boolean).join(" - ");
    const isin = [p[1], p[2]].map((x) => x?.trim().toUpperCase()).find((x) => x && /^IN[A-Z0-9]{10}$/.test(x));
    if (isin) out.push({ isin, scheme });
  }
  return out;
}
