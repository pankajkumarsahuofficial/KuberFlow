import { RULES, type Regime } from "@kuberflow/core";
import type { TaxData } from "@/lib/tax-data";

export interface HeadLine {
  label: string;
  value: number;
  /** Where the number comes from or how it is taxed. */
  note?: string;
}
export interface Head {
  id: "salary" | "house" | "business" | "cg" | "other";
  title: string;
  lines: HeadLine[];
  total: number;
}

/**
 * Income under the five heads of the Income-tax Act (section 14), in the order the ITR uses:
 * Salaries, House property, Business or profession, Capital gains, Other sources.
 * Figures are before set-off of losses and before Chapter VI-A deductions.
 */
export function incomeHeads(data: TaxData, regime: Regime): Head[] {
  const i = data.input;
  const std = RULES[regime].standardDeduction;
  const old = regime === "old";
  const exempt = old ? data.exemptAllowances : 0;
  const pt = old ? data.professionalTax : 0;
  const salaryNet = Math.max(0, i.salary - exempt - std - pt);

  const rent = data.receipts.rent;
  const homeInt = old
    ? Math.min(i.deductions?.homeLoanInterest ?? 0, 200_000)
    : 0;
  const prof = data.receipts.professional;
  const biz = data.receipts.business;
  const ltcg = i.ltcgEquity ?? 0;

  const heads: Head[] = [
    {
      id: "salary",
      title: "Salaries",
      lines: [
        {
          label: "Gross salary (sec 17(1), 17(2), 17(3))",
          value: i.salary,
          note:
            data.salarySource === "form16"
              ? "From Form 16"
              : data.salarySource === "payslips"
                ? "From payslips"
                : "No salary added",
        },
        ...(exempt
          ? [
              {
                label: "Less: allowances exempt under sec 10 (HRA, LTA...)",
                value: -exempt,
              },
            ]
          : []),
        {
          label: "Less: standard deduction (sec 16(ia))",
          value: -Math.min(std, i.salary),
        },
        ...(pt
          ? [{ label: "Less: professional tax (sec 16(iii))", value: -pt }]
          : []),
      ],
      total: salaryNet,
    },
    {
      id: "house",
      title: "House property",
      lines: [
        ...(rent
          ? [
              { label: "Rent received", value: rent },
              {
                label: "Less: 30% standard deduction (sec 24(a))",
                value: -Math.round(rent * 0.3),
              },
            ]
          : []),
        ...(homeInt
          ? [
              {
                label:
                  "Less: home loan interest, self-occupied (sec 24(b), max ₹2 lakh)",
                value: -homeInt,
                note: "Old regime only",
              },
            ]
          : []),
      ],
      total: Math.round(rent * 0.7) - homeInt,
    },
    {
      id: "business",
      title: "Profits and gains of business or profession",
      lines: [
        ...(prof
          ? [
              {
                label: "Professional receipts (freelance, consulting)",
                value: prof,
              },
              {
                label: "Income at 50% (presumptive, sec 44ADA)",
                value: Math.round(prof * 0.5),
              },
            ]
          : []),
        ...(biz
          ? [
              { label: "Business receipts", value: biz },
              {
                label:
                  "Income at 6% of digital receipts (presumptive, sec 44AD)",
                value: Math.round(biz * 0.06),
              },
            ]
          : []),
        ...((i.fnoIncome ?? 0) !== 0
          ? [
              {
                label: "F&O trading (non-speculative business)",
                value: i.fnoIncome ?? 0,
                note: `Turnover ₹${Math.round(data.fnoTurnover).toLocaleString("en-IN")}`,
              },
            ]
          : []),
        ...((i.intradayIncome ?? 0) !== 0
          ? [
              {
                label: "Intraday shares (speculative business, sec 43(5))",
                value: i.intradayIncome ?? 0,
              },
            ]
          : []),
      ],
      total:
        (i.businessIncome ?? 0) + (i.fnoIncome ?? 0) + (i.intradayIncome ?? 0),
    },
    {
      id: "cg",
      title: "Capital gains",
      lines: [
        {
          label: "Short term, listed shares and equity funds (sec 111A, 20%)",
          value: i.stcgEquity ?? 0,
        },
        {
          label:
            "Long term, listed shares and equity funds (sec 112A, 12.5% above ₹1.25 lakh)",
          value: ltcg,
        },
        ...(data.otherRealised.length
          ? [
              { label: "Short term, gold, silver, overseas funds and bonds (slab rate)", value: i.stcgOther ?? 0 },
              { label: "Long term, gold, silver, overseas funds and bonds (sec 112, 12.5%)", value: i.ltcgOther ?? 0 },
            ]
          : []),
        ...(data.debtMfGain
          ? [
              {
                label: "Debt mutual funds (sec 50AA, taxed at slab rate)",
                value: Math.round(data.debtMfGain),
              },
            ]
          : []),
      ],
      total: (i.stcgEquity ?? 0) + ltcg + (i.stcgOther ?? 0) + (i.ltcgOther ?? 0) + Math.round(data.debtMfGain),
    },
    {
      id: "other",
      title: "Income from other sources",
      lines: [
        {
          label: "Interest from savings account",
          value: Math.round(data.savingsInterest),
        },
        {
          label: "Interest from deposits (FD, RD) and other interest",
          value: Math.round(data.depositInterest),
        },
        { label: "Dividends", value: Math.round(data.dividends) },
        ...(data.receipts.other
          ? [{ label: "Other taxable income", value: Math.round(data.receipts.other) }]
          : []),
      ],
      total: Math.round(
        data.savingsInterest +
          data.depositInterest +
          data.dividends +
          data.receipts.other,
      ),
    },
  ];
  return heads;
}
