import {
  inr,
  int,
  pos,
  sum,
  TAN,
  type ItrFormName,
  type ItrInput,
  type LoanDetail,
} from "./input";
import { LAST_BELATED_2026, LAST_REVISED_2026, type ItrFigures } from "./figures";

/** Parts of the return that two or more forms share, in the official field names. */
type F = ItrFigures;

export const dateRange = (q: number[], second = "Upto15Of9") => ({
  DateRange: {
    Upto15Of6: pos(q[0] ?? 0),
    [second]: pos(q[1] ?? 0),
    Up16Of9To15Of12: pos(q[2] ?? 0),
    Up16Of12To15Of3: pos(q[3] ?? 0),
    Up16Of3To31Of3: pos(q[4] ?? 0),
  },
});

export const creationInfo = (x: ItrInput) => ({
  SWVersionNo: "1.0",
  SWCreatedBy: "SW00000000",
  JSONCreatedBy: "SW00000000",
  JSONCreationDate: x.filingDate,
  IntermediaryCity: "Delhi",
  Digest: "-",
});

export const formInfo = (form: ItrFormName, description: string) => ({
  FormName: form,
  Description: description,
  AssessmentYear: "2026",
  SchemaVer: "Ver1.0",
  FormVer: "Ver1.0",
});

export function personalInfo(x: ItrInput) {
  const p = x.person;
  return {
    AssesseeName: {
      ...(p.firstName ? { FirstName: p.firstName.slice(0, 25) } : {}),
      ...(p.middleName ? { MiddleName: p.middleName.slice(0, 25) } : {}),
      SurNameOrOrgName: p.lastName.slice(0, 75),
    },
    PAN: p.pan,
    Address: {
      ResidenceNo: p.flat.slice(0, 50),
      LocalityOrArea: p.locality.slice(0, 50),
      CityOrTownOrDistrict: p.city.slice(0, 50),
      StateCode: p.stateCode,
      CountryCode: "91",
      PinCode: p.pin,
      CountryCodeMobile: 91,
      MobileNo: p.mobile,
      EmailAddress: p.email,
    },
    // "Is the secondary address the same as the primary one?" No would need a second address.
    SecondaryAdd: "Y",
    DOB: p.dob,
    ...(p.aadhaar ? { AadhaarCardNo: p.aadhaar } : {}),
  };
}

/** Section the return is filed under: 139(1) in time, 139(4) belated, 139(5) revised. */
export const filedUnder = (x: ItrInput, f: F) => ({
  ReturnFileSec: x.original ? 17 : f.late ? 12 : 11,
  ...(x.original ? { ReceiptNo: x.original.ack, OrigRetFiledDate: x.original.date } : {}),
});

/** ITR-1 and ITR-4 have no field for the date. */
export const verification = (x: ItrInput, dated = true) => ({
  Declaration: {
    AssesseeVerName: [x.person.firstName, x.person.middleName, x.person.lastName].filter(Boolean).join(" ").slice(0, 125),
    FatherName: x.person.fatherName.slice(0, 125),
    AssesseeVerPAN: x.person.pan,
  },
  Capacity: "S",
  ...(dated ? { Date: x.filingDate } : {}),
  Place: x.person.city.slice(0, 50),
});

export const bankRows = (x: ItrInput) => {
  const refund = Math.max(0, x.banks.findIndex((b) => b.refund));
  return x.banks.map((b, i) => ({
    IFSCCode: b.ifsc,
    BankName: b.bankName.slice(0, 125),
    BankAccountNo: b.accountNo,
    AccountType: b.type,
    UseForRefund: i === refund ? "true" : "false",
  }));
};

export const taxesPaid = (f: F) => ({
  AdvanceTax: f.paid.advance,
  TDS: f.paid.tds,
  TCS: 0,
  SelfAssessmentTax: f.paid.self,
  TotalTaxesPaid: f.paid.total,
});

export const interestAndFees = (f: F) => ({
  IntrstPayUs234A: f.interest.a234,
  IntrstPayUs234B: f.interest.b234,
  IntrstPayUs234C: f.interest.c234,
  LateFilingFee234F: f.interest.f234,
  ...(f.interest.i234 ? { FeeFurnish234I: f.interest.i234 } : {}),
});

export const challanTable = (f: F) =>
  f.paid.challans.length
    ? {
        TaxPayment: f.paid.challans.map((c) => ({
          BSRCode: c.bsr,
          DateDep: c.date,
          SrlNoOfChaln: c.challan,
          Amt: pos(c.amount),
        })),
        TotalTaxPayments: f.paid.advance + f.paid.self,
      }
    : null;

export const salaryTds = (x: ItrInput, f: F) =>
  f.paid.tdsSalary && x.employer
    ? {
        TDSonSalary: [
          {
            EmployerOrDeductorOrCollectDetl: {
              TAN: x.employer.tan,
              EmployerOrDeductorOrCollecterName: x.employer.name.slice(0, 125),
            },
            IncChrgSal: f.salary.head,
            TotalTDSSal: f.paid.tdsSalary,
          },
        ],
        TotalTDSonSalaries: f.paid.tdsSalary,
      }
    : null;

const TDS_SECTION = { dividend: "194", interest: "94A" } as const;

/** Schedule TDS2 of ITR-2 and ITR-3. */
export const otherTds2 = (f: F) =>
  f.paid.tdsRows.length
    ? {
        TDSOthThanSalaryDtls: f.paid.tdsRows.map((r) => ({
          TDSCreditName: "S",
          TANOfDeductor: r.tan,
          TDSSection: TDS_SECTION[r.head],
          TaxDeductCreditDtls: { TaxDeductedOwnHands: pos(r.tds), TaxClaimedOwnHands: pos(r.tds) },
          GrossAmount: pos(r.gross),
          HeadOfIncome: "OS",
          AmtCarriedFwd: 0,
        })),
        TotalTDSonOthThanSals: f.paid.tdsOther,
      }
    : null;

export const otherTds1 = (f: F) =>
  f.paid.tdsRows.length
    ? {
        TDSonOthThanSal: f.paid.tdsRows.map((r) => ({
          EmployerOrDeductorOrCollectDetl: { TAN: r.tan, EmployerOrDeductorOrCollecterName: r.deductor.slice(0, 125) },
          TDSSection: TDS_SECTION[r.head],
          AmtForTaxDeduct: pos(r.gross),
          DeductedYr: "2025",
          TotTDSOnAmtPaid: pos(r.tds),
          ClaimOutOfTotTDSOnAmtPaid: pos(r.tds),
        })),
        TotalTDSonOthThanSals: f.paid.tdsOther,
      }
    : null;

export const otherTds4 = (f: F) =>
  f.paid.tdsRows.length
    ? {
        TDSonOthThanSalDtls: f.paid.tdsRows.map((r) => ({
          TANOfDeductor: r.tan,
          TDSDeducted: pos(r.tds),
          TDSSection: TDS_SECTION[r.head],
          TDSClaimed: pos(r.tds),
          GrossAmount: pos(r.gross),
          HeadOfIncome: "OS",
          TDSCreditCarriedFwd: 0,
        })),
        TotalTDSonOthThanSals: f.paid.tdsOther,
      }
    : null;

const loanRow = (l: LoanDetail) => ({
  LoanTknFrom: l.isBank ? "B" : "I",
  BankOrInstnName: l.lender.slice(0, 125),
  LoanAccNoOfBankOrInstnRefNo: l.accountNo,
  DateofLoan: l.date,
  TotalLoanAmt: pos(l.total),
  LoanOutstndngAmt: pos(l.outstanding),
});
const loanKnown = (l: LoanDetail) => !!(l.lender && l.accountNo && l.date && pos(l.total));

/** Splits `total` over the loans in proportion to their interest, so the rows add up to what is claimed. */
function shareOut(loans: LoanDetail[], total: number): number[] {
  const all = sum(loans, (l) => pos(l.interest));
  let given = 0;
  return loans.map((l, i) => {
    const n = i === loans.length - 1 ? total - given : all > 0 ? int((total * pos(l.interest)) / all) : 0;
    given += n;
    return n;
  });
}

/** Schedule HP rows: the rented house, and in the old regime the own house with its loan interest. */
export function properties(x: ItrInput, f: F): unknown[] {
  const h = f.house;
  const address = (p: { address: string; city: string; stateCode: string; pin: number }) => ({
    AddrDetail: p.address.slice(0, 200),
    CityOrTownOrDistrict: p.city.slice(0, 50),
    StateCode: p.stateCode,
    CountryCode: "91",
    PinCode: p.pin,
  });
  const owner = { PropertyOwner: "SE", PropCoOwnedFlg: "NO", AsseseeShareProperty: 100 };
  const rows: Record<string, unknown>[] = [];
  if (h.rent > 0 && x.rentedProperty)
    rows.push({
      AddressDetailWithZipCode: address(x.rentedProperty),
      ...owner,
      ifLetOut: "L",
      ...(x.rentedProperty.tenant ? { TenantDetails: [{ TenantSNo: 1, NameofTenant: x.rentedProperty.tenant.slice(0, 125) }] } : {}),
      Rentdetails: {
        AnnualLetableValue: h.rent,
        RentNotRealized: 0,
        LocalTaxes: 0,
        TotalUnrealizedAndTax: 0,
        BalanceALV: h.rent,
        AnnualOfPropOwned: h.rent,
        ThirtyPercentOfBalance: h.rentDeduction,
        IntOnBorwCap: 0,
        TotalDeduct: h.rentDeduction,
        IncomeOfHP: h.letOut,
      },
    });
  if (h.homeInterest > 0) {
    const loans = (x.homeLoans ?? []).filter(loanKnown);
    const shares = shareOut(loans, h.homeInterest);
    rows.push({
      AddressDetailWithZipCode: address({ ...x.person, address: `${x.person.flat}, ${x.person.locality}` }),
      ...owner,
      ifLetOut: "S",
      Rentdetails: {
        AnnualLetableValue: 0,
        RentNotRealized: 0,
        LocalTaxes: 0,
        TotalUnrealizedAndTax: 0,
        BalanceALV: 0,
        AnnualOfPropOwned: 0,
        ThirtyPercentOfBalance: 0,
        IntOnBorwCap: h.homeInterest,
        ...(loans.length
          ? {
              Section24B: {
                Section24BDtls: loans.map((l, i) => ({ ...loanRow(l), InterestUs24B: shares[i] })),
                TotalInterestUs24B: h.homeInterest,
              },
            }
          : {}),
        TotalDeduct: h.homeInterest,
        IncomeOfHP: -h.homeInterest,
      },
    });
  }
  return rows.map((r, i) => ({ HPSNo: i + 1, ...r }));
}

/** Schedules 80C, 80D and 80E with the proof behind each claim (old regime). */
export function deductionProofs(x: ItrInput, f: F) {
  const out: Record<string, unknown> = {};
  if (!f.old) return out;
  const c = f.claimed;
  const items = (x.proofs?.sec80C ?? []).filter((i) => i.id && pos(i.amount) > 0);
  if (c.Section80C > 0 && items.length) {
    // The rows must add up to the claim, which stops at 1.5 lakh.
    let room = c.Section80C;
    const rows = items.flatMap((i) => {
      const Amount = Math.min(room, pos(i.amount));
      room -= Amount;
      return Amount > 0 ? [{ Amount, IdentificationNo: i.id.slice(0, 50) }] : [];
    });
    if (room === 0) out.Schedule80C = { Schedule80CDtls: rows, TotalAmt: c.Section80C };
  }
  const health = (x.proofs?.sec80D ?? []).filter((i) => i.insurer && i.policyNo && pos(i.amount) > 0);
  if (c.Section80D > 0 && health.length) {
    let room = c.Section80D;
    const rows = health.flatMap((i) => {
      const HealthInsAmt = Math.min(room, pos(i.amount));
      room -= HealthInsAmt;
      return HealthInsAmt > 0 ? [{ InsurerName: i.insurer.slice(0, 125), PolicyNo: i.policyNo.slice(0, 50), HealthInsAmt }] : [];
    });
    if (room === 0) {
      const table = { Sch80DInsDtls: rows, TotalPayments: c.Section80D };
      out.Schedule80D = {
        Sec80DSelfFamSrCtznHealth: {
          SeniorCitizenFlag: f.senior ? "Y" : "N",
          // ITR-2 and ITR-3 want all four amounts, also the ones that are zero.
          SelfAndFamily: f.senior ? 0 : c.Section80D,
          SelfAndFamilySeniorCitizen: f.senior ? c.Section80D : 0,
          Parents: 0,
          ParentsSeniorCitizen: 0,
          ...(f.senior
            ? { HlthInsPremSlfFamSrCtzn: c.Section80D, Sec80DSelfFamSrCtznHIDtls: table }
            : { HealthInsPremSlfFam: c.Section80D, Sec80DSelfFamHIDtls: table }),
          ParentsSeniorCitizenFlag: "P",
          EligibleAmountOfDedn: c.Section80D,
        },
      };
    }
  }
  const edu = (x.proofs?.educationLoans ?? []).filter(loanKnown);
  if (c.Section80E > 0 && edu.length) {
    const shares = shareOut(edu, c.Section80E);
    out.Schedule80E = {
      Schedule80EDtls: edu.map((l, i) => ({ ...loanRow(l), Interest80E: shares[i] })),
      TotalInterest80E: c.Section80E,
    };
  }
  return out;
}

export const pran = (x: ItrInput, f: F) =>
  f.claimed.Section80CCD1B > 0 && /^[0-9]{12}$/.test(x.proofs?.pran ?? "") ? { PRANDtls: [{ PRANNum: x.proofs!.pran }] } : {};

/** HRA working, the same table in all forms except for the salary row of ITR-1 and ITR-4. */
export function hraTable(f: F, withBasic: boolean) {
  const h = f.salary.hra;
  if (!h || h.exempt <= 0) return null;
  return {
    Placeofwork: h.metro ? "1" : "2",
    ActlHRARecv: h.received,
    ActlRentPaid: h.rent,
    DtlsSalUsSec171: f.salary.basic,
    ...(withBasic ? { BasicSalary: f.salary.basic } : {}),
    ActlRentPaid10Per: Math.max(0, h.rent - h.tenth),
    Sal40Or50Per: h.share,
    EligbleExmpAllwncUs13A: h.exempt,
  };
}
export const exemptAllowances = (f: F) =>
  f.salary.hra && f.salary.exempt > 0 ? [{ SalNatureDesc: "10(13A)", SalOthAmount: f.salary.exempt }] : null;

/** Everything that stops the return, is still needed, or is worth knowing, whichever the form. */
export function review(x: ItrInput, f: F, form: ItrFormName) {
  const stop: string[] = [];
  const missing: string[] = [];
  const warnings: string[] = [];
  const need = (ok: unknown, text: string) => {
    if (!ok) missing.push(text);
  };

  // ---------- When it can be filed ----------
  if (x.original) {
    if (!/^[0-9]{15}$/.test(x.original.ack)) missing.push("The 15-digit acknowledgement number of the return you filed first");
    if (!x.original.date) missing.push("The date you filed the first return");
    if (x.filingDate > LAST_REVISED_2026)
      stop.push("A revised return for FY 2025-26 could be filed only until 31 March 2027. Ask a CA about an updated return (ITR-U).");
    else if (x.filingDate <= LAST_BELATED_2026)
      warnings.push("File this revised return by 31 December 2026: from 1 January 2027 it costs a fee of ₹1,000 or ₹5,000 (section 234-I).");
    warnings.push(
      "The refund or tax shown is for the whole year. If you already got a refund on the first return, only the difference is paid or due.",
    );
  } else if (x.filingDate > LAST_BELATED_2026) {
    stop.push("A first return for FY 2025-26 could be filed only until 31 December 2026. Ask a CA about an updated return (ITR-U).");
  }
  if (f.old && f.late)
    stop.push("The old tax regime can be chosen only in a return filed by the due date. Switch to the new regime.");
  if (f.old && x.original && !f.late)
    warnings.push("The old regime is accepted in a revised return only if you may still choose it. If the first return used the new regime, ask a CA first.");
  if (f.late && f.carry.stcl + f.carry.ltcl + f.carry.business + f.carry.speculative > 0)
    warnings.push("This return is after the due date, so this year's capital and business losses cannot be carried to next year.");

  // ---------- Person ----------
  const p = x.person;
  need(/^[A-Z]{3}P[A-Z][0-9]{4}[A-Z]$/.test(p.pan), "A valid personal PAN");
  need(p.lastName, "Full name");
  need(p.dob, "Date of birth");
  need(p.fatherName, "Father's name");
  need(p.flat, "Flat / house number");
  need(p.locality, "Area / locality");
  need(p.city, "City");
  need(p.stateCode, "State");
  need(/^[1-9][0-9]{5}$/.test(String(p.pin)), "PIN code");
  need(/^[1-9][0-9]{9}$/.test(String(p.mobile)), "Mobile number");
  need(p.email, "Email");
  need(x.banks.length, "Bank account (IFSC, bank name, account number)");

  // ---------- Salary and TDS ----------
  if (f.salary.gross > 0) {
    need(x.employer?.name, "Employer name");
    if (form === "ITR-2" || form === "ITR-3") {
      need(x.employer?.address, "Employer address");
      need(x.employer?.city, "Employer city");
    }
    if (pos(x.salary.tds) > 0 && !f.paid.tdsSalary)
      missing.push(`Employer's TAN (Form 16). Without it the salary TDS of ${inr(pos(x.salary.tds))} is not claimed`);
    if (!f.old && pos(x.salary.exempt) > 0)
      warnings.push(
        `Form 16 shows exempt allowances of ${inr(pos(x.salary.exempt))}. The new regime does not allow most of them, so none is taken here. If yours is one that is still allowed (such as gratuity or leave encashment on retirement), add it in the Offline Utility.`,
      );
    if (f.old && f.salary.exempt > 0 && !f.salary.hra)
      missing.push("Type of each exempt allowance (for HRA: the rent you paid and whether the city is a metro)");
  }
  for (const r of x.otherTds)
    if (pos(r.tds) > 0 && !TAN.test(r.tan ?? ""))
      missing.push(`TAN of ${r.deductor || "the payer"} (Form 26AS). Without it TDS of ${inr(pos(r.tds))} is not claimed`);
  for (const c of x.payments)
    if (pos(c.amount) > 0 && !f.paid.challans.includes(c))
      missing.push(`BSR code and challan number of the ${inr(pos(c.amount))} tax payment of ${c.date}. Without them it is not claimed`);

  // ---------- House ----------
  if (f.house.rent > 0) {
    const r = x.rentedProperty;
    need(r?.address && r.city && r.stateCode && r.pin, "Address of the rented house");
    need(r?.tenant, "Tenant's name");
  }
  if (f.house.homeInterest > 0)
    need((x.homeLoans ?? []).some(loanKnown), "Home loan details: bank, account number, date and amount of the loan");
  if (!f.old && pos(x.homeLoanInterest) > 0)
    warnings.push("Home loan interest on the house you live in is not deductible in the new regime, so it is left out.");

  // ---------- Deductions ----------
  if (f.old) {
    const done = deductionProofs(x, f);
    if (f.claimed.Section80C > 0) need(done.Schedule80C, "Policy or account number for every 80C payment");
    if (f.claimed.Section80D > 0) need(done.Schedule80D, "Insurer and policy number for the 80D health insurance");
    if (f.claimed.Section80E > 0) need(done.Schedule80E, "Education loan details: bank, account number, date and amount of the loan");
    if (f.claimed.Section80CCD1B > 0) need(Object.keys(pran(x, f)).length, "PRAN (12-digit NPS number)");
    if (pos(x.deductions.sec80D) > f.claimed.Section80D)
      warnings.push(`80D is taken only up to ${inr(f.claimed.Section80D)} for you and your family. A policy for your parents has its own limit: add it in the Offline Utility.`);
    if (f.claimed.Section80TTA + f.claimed.Section80TTB > 0)
      warnings.push(`The interest deduction ${f.senior ? "80TTB" : "80TTA"} was added by itself.`);
  }

  // ---------- Earlier losses ----------
  const earlier = f.past.stcl + f.past.ltcl + f.past.speculative + f.past.nonSpeculative;
  if (earlier > 0 && (form === "ITR-2" || form === "ITR-3")) {
    for (const l of x.pastLosses)
      if (!l.filedOn) missing.push(`The date you filed the return for FY ${l.fy} (needed to use its losses)`);
  }

  if (f.other.anyOther > 0)
    warnings.push(`Other income of ${inr(f.other.anyOther)} is taxed at your normal rate here. Lottery, game show and online game winnings are taxed at 30%: if any of it is that, correct Schedule OS.`);

  // ---------- Tax ----------
  if (f.balance > 0)
    warnings.push(
      `Tax still to pay: ${inr(f.balance)}. Pay it on the portal first (e-Pay Tax, self-assessment tax, type 300) and add the challan here.`,
    );
  if (f.interest.a234 + f.interest.b234 + f.interest.c234 > 0)
    warnings.push(`Interest of ${inr(f.interest.a234 + f.interest.b234 + f.interest.c234)} (sections 234A, 234B, 234C) is included. The Offline Utility works it out again on the day you file.`);
  if (f.totalIncome > 10_000_000) missing.push("Assets and liabilities (Schedule AL), because the income is above ₹1 crore. Fill it in the Offline Utility");
  if (x.ltcgRows.some((r) => r.grandfathered))
    warnings.push("Some shares were bought before 1 February 2018. Their price on 31 January 2018 can lower the gain: enter it in Schedule 112A in the Offline Utility.");
  return { stop, missing, warnings };
}
