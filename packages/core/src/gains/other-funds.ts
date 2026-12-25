import { isLongTerm, type RealisedGain } from "./fifo";

/**
 * Gold, silver and overseas funds are not equity-oriented (less than 65% in Indian shares), and since
 * they hold little debt they are not "specified mutual funds" either. For sales from 1 April 2025:
 * long term after 24 months (12 months for an exchange-traded fund) at 12.5% without the 1.25 lakh
 * exemption, short term at the slab rate. Earlier years had other rules, which are not modelled here.
 */
export const OTHER_FUND_RULE_FROM = "2025-04-01";

export type OtherFund = "fund" | "etf";

const OVERSEAS =
  /\b(overseas|offshore|global|international|nasdaq|nyse|fang|s ?& ?p 500|hang seng|greater china|china|taiwan|japan|asean|asian|europe|emerging markets?|us (equity|bluechip|specific|treasury|flexible|technology)|world (gold|mining|energy|agriculture))\b/i;
const METAL = /\b(gold|silver)\b/i;
/** Names that look foreign but hold Indian shares. */
const INDIAN = /\b(magnum global|mnc)\b/i;
/** NSE symbols and names of gold, silver and overseas ETFs. */
const ETF = /(gold|silver).*(etf|bees|case|iete)|^(hdfc|axis|kotak|sbi|uti|lic|qg)?(gold|silver)\d*$|^(mon100|mafang|masptop50|mahktech|hngsngbees|monq50)$/i;

/** Decided from the name, because reports do not give the fund category. Null: shares, equity and debt funds. */
export function otherFund(name: string, segment: string, isin = ""): OtherFund | null {
  const n = name.trim();
  if (segment === "MF") return !INDIAN.test(n) && (METAL.test(n) || OVERSEAS.test(n)) ? "fund" : null;
  if (segment !== "EQ" || (isin && !isin.startsWith("INF"))) return null;
  return ETF.test(n) || (isin && (METAL.test(n) || OVERSEAS.test(n))) ? "etf" : null;
}

/** Takes the sales of such funds out of the equity ones and works out again whether each is long term. */
export function splitOtherFunds(realised: RealisedGain[], kindOf: (symbol: string) => OtherFund | null) {
  const equity: RealisedGain[] = [];
  const other: RealisedGain[] = [];
  for (const g of realised) {
    const kind = g.bucket === "INTRADAY" || g.sellDate < OTHER_FUND_RULE_FROM ? null : kindOf(g.symbol);
    if (!kind) equity.push(g);
    else other.push({ ...g, bucket: isLongTerm(g.buyDate, g.sellDate, kind === "etf" ? 12 : 24) ? "LTCG" : "STCG" });
  }
  return { equity, other };
}
