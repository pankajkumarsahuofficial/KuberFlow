import { isDebtFund } from "./broker/cas";

/** Asset classes shown on the Portfolio "Asset mix" card. */
export type AssetClass =
  | "stocks"
  | "equity_mf"
  | "hybrid_mf"
  | "debt_mf"
  | "gold_silver"
  | "bonds"
  | "fixed_income"
  | "retirement"
  | "real_estate"
  | "other";

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  stocks: "Stocks and equity ETFs",
  equity_mf: "Equity mutual funds",
  hybrid_mf: "Hybrid mutual funds",
  debt_mf: "Debt mutual funds",
  gold_silver: "Gold and silver",
  bonds: "Bonds and SGB",
  fixed_income: "FD, RD and small savings",
  retirement: "PPF, EPF and NPS",
  real_estate: "Real estate",
  other: "Other",
};

const GOLD = /\bgold|silver|goldbees|silverbees|\bsgb\b/i;
const DEBT_ETF =
  /liquid ?bees|liquid etf|bharat bond|gilt etf|g-?sec etf|bond etf|nifty 1d rate|money market etf|liquidcase|liquid ?iete/i;
const BOND = /\bbond|\bncd\b|debenture|\bt-?bill|g-?sec|treasury|\bsdl\b/i;
const HYBRID =
  /hybrid|balanced|multi ?asset|asset allocation|equity savings|arbitrage|dynamic asset|retirement fund|children/i;

/** Class of a holding from a broker, depository or mutual fund statement. */
export function classOfHolding(
  name: string,
  kind: string,
  isin = "",
): AssetClass {
  const isMf =
    kind === "MF" || (isin.startsWith("INF") && !/etf|bees/i.test(name));
  if (/\bsgb\b|sovereign gold bond/i.test(name) || /^IN0020/.test(isin))
    return "bonds";
  if (GOLD.test(name)) return "gold_silver";
  if (isMf) {
    if (HYBRID.test(name)) return "hybrid_mf";
    if (isDebtFund(name)) return "debt_mf";
    return "equity_mf";
  }
  if (DEBT_ETF.test(name)) return "debt_mf";
  if (BOND.test(name) || /^IN[0-9]/.test(isin)) return "bonds"; // government securities have ISINs like IN0020...
  return "stocks";
}

/** Class of an entry on the Other investments page. */
export function classOfAsset(kind: string): AssetClass {
  switch (kind) {
    case "gold":
    case "silver":
      return "gold_silver";
    case "sgb":
    case "bonds":
      return "bonds";
    case "fd":
    case "rd":
    case "ssy":
      return "fixed_income";
    case "ppf":
    case "epf":
    case "nps":
      return "retirement";
    case "property":
      return "real_estate";
    default:
      return "other";
  }
}

export interface MixHolding {
  source: string;
  asOn: string;
  isin: string;
  name: string;
  kind: string;
  valuePaise: number;
}

/** Which statements describe the same money: within a family only the newest one counts. */
export function sourceFamily(source: string): string {
  if (source.startsWith("groww"))
    return source === "groww_mf" ? "mf_groww" : "groww";
  if (source === "nsdl" || source === "cdsl" || source === "unknown")
    return "depository";
  return source;
}

/**
 * Merges holdings from all statements without counting the same thing twice:
 * - per family, only the newest statement date is used;
 * - an NSDL/CDSL statement already covers every demat account, so broker share rows whose ISIN
 *   it lists are dropped; a mutual fund CAS (mf_statement) likewise covers all mutual funds.
 */
export function mergeHoldings(rows: MixHolding[]): MixHolding[] {
  const newest = new Map<string, string>();
  for (const r of rows) {
    const f = sourceFamily(r.source);
    if (!newest.has(f) || newest.get(f)! < r.asOn) newest.set(f, r.asOn);
  }
  const keep = rows.filter(
    (r) => newest.get(sourceFamily(r.source)) === r.asOn,
  );
  // within a family, two sources on the same day (e.g. Groww API and Groww statement): one row per ISIN
  const seen = new Set<string>();
  const dedup = keep.filter((r) => {
    const k = `${sourceFamily(r.source)}|${r.isin || r.name}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const depIsins = new Set(
    dedup
      .filter((r) => sourceFamily(r.source) === "depository")
      .map((r) => r.isin),
  );
  const casIsins = new Set(
    dedup.filter((r) => r.source === "mf_statement").map((r) => r.isin),
  );
  return dedup.filter((r) => {
    const fam = sourceFamily(r.source);
    if (fam !== "depository" && r.kind !== "MF" && depIsins.has(r.isin))
      return false;
    if (r.source !== "mf_statement" && r.kind === "MF" && casIsins.has(r.isin))
      return false;
    return true;
  });
}

export interface MixLine {
  cls: AssetClass;
  label: string;
  valuePaise: number;
  share: number; // 0..1
  items: { name: string; valuePaise: number }[];
}

export function assetMix(
  entries: { cls: AssetClass; name: string; valuePaise: number }[],
): MixLine[] {
  const by = new Map<AssetClass, MixLine>();
  for (const e of entries) {
    if (!(e.valuePaise > 0)) continue;
    const l = by.get(e.cls) ?? {
      cls: e.cls,
      label: ASSET_CLASS_LABEL[e.cls],
      valuePaise: 0,
      share: 0,
      items: [],
    };
    l.valuePaise += e.valuePaise;
    l.items.push({ name: e.name, valuePaise: e.valuePaise });
    by.set(e.cls, l);
  }
  const total = [...by.values()].reduce((s, l) => s + l.valuePaise, 0);
  return [...by.values()]
    .map((l) => ({
      ...l,
      share: total ? l.valuePaise / total : 0,
      items: l.items.sort((a, b) => b.valuePaise - a.valuePaise),
    }))
    .sort((a, b) => b.valuePaise - a.valuePaise);
}
