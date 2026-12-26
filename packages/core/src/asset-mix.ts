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
// Indian company ISINs carry the security type in characters 8-9: 01 is a share, 07 a debenture, 08 a bond.
// Broker names such as "12CCIL30D" or "HIMRPL-11%-17-3-29-PVT" don't say that they are bonds.
const BOND_ISIN = /^INE[0-9A-Z]{4}0[78]/;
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
  if (BOND.test(name) || BOND_ISIN.test(isin) || /^IN[0-9]/.test(isin)) return "bonds"; // government securities have ISINs like IN0020...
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

const holdingKey = (r: MixHolding) => r.isin || r.name;

/**
 * Merges holdings from all statements without counting the same thing twice:
 * - per family, only the newest statement date is used;
 * - an NSDL/CDSL statement covers every demat account and a mutual fund CAS (mf_statement) covers all funds,
 *   so what they list also stands in broker files. The newer of the two counts; on the same date, the wider one;
 * - what only the older statement lists was probably sold since (or is spelled differently in the newer file).
 *   It is left out when newer files list at least half of that statement's holdings of the same kind,
 *   which shows that they describe the same accounts. These rows are returned as `leftOut`.
 */
export function mergeHoldings<T extends MixHolding>(rows: T[]): { held: T[]; leftOut: T[] } {
  const newest = new Map<string, string>();
  for (const r of rows) {
    const f = sourceFamily(r.source);
    if (!newest.has(f) || newest.get(f)! < r.asOn) newest.set(f, r.asOn);
  }
  // within a family, two sources on the same day (e.g. Groww API and Groww statement): one row per ISIN
  const seen = new Set<string>();
  let held = rows.filter((r) => {
    const f = sourceFamily(r.source);
    const k = `${f}|${holdingKey(r)}`;
    if (newest.get(f) !== r.asOn || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const leftOut: T[] = [];

  /** Settles one wide statement against the narrower ones for shares or for funds. */
  const settle = (wide: string, mf: boolean) => {
    const same = (r: MixHolding) => (r.kind === "MF") === mf;
    const own = held.filter((r) => sourceFamily(r.source) === wide && same(r));
    // The depository statement is wider than a fund CAS for shares only; for funds the CAS is the wider one.
    const others = held.filter((r) => {
      const f = sourceFamily(r.source);
      return f !== wide && same(r) && !(wide === "mf_statement" && f === "depository");
    });
    if (!own.length || !others.length) return;
    const date = own[0]!.asOn;
    const newer = new Set(others.filter((r) => r.asOn > date).map(holdingKey));
    const ownKeys = new Set(own.map(holdingKey));
    const replaced = own.filter((r) => newer.has(holdingKey(r)));
    const gone = replaced.length * 2 >= own.length ? own.filter((r) => !newer.has(holdingKey(r))) : [];
    leftOut.push(...gone);
    const drop = new Set<T>([...replaced, ...gone, ...others.filter((r) => r.asOn <= date && ownKeys.has(holdingKey(r)))]);
    held = held.filter((r) => !drop.has(r));
  };
  settle("mf_statement", true);
  settle("depository", true);
  settle("depository", false);
  return { held, leftOut };
}

/**
 * Groww's API gives the average buy price, not the market price. Its holdings get the price of the latest
 * other statement that lists the same security; without one, the buy price stays.
 */
export function atMarketPrice<T extends MixHolding & { qty: number }>(rows: T[]): T[] {
  const priced = new Map<string, T>();
  for (const r of rows) {
    if (r.source === "groww" || !r.isin || !(r.qty > 0) || !(r.valuePaise > 0)) continue;
    if ((priced.get(r.isin)?.asOn ?? "") < r.asOn) priced.set(r.isin, r);
  }
  return rows.map((r) => {
    const p = r.source === "groww" ? priced.get(r.isin) : undefined;
    return p ? { ...r, valuePaise: Math.round((p.valuePaise / p.qty) * r.qty) } : r;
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
