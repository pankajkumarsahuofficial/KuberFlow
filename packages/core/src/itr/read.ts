import type { ItrBank, ItrEmployer, ItrPerson } from "./input";

/** What an earlier return, its acknowledgement or the portal's pre-filled file already says about the person. */
export interface FiledReturn {
  /** The year of income, "2025-26" for assessment year 2026-27. */
  fy?: string;
  pan?: string;
  /** Set only on a return that was really filed. */
  ack?: string;
  filedOn?: string;
  person: Partial<Omit<ItrPerson, "pan" | "aadhaar">>;
  employer?: Partial<ItrEmployer>;
  banks: ItrBank[];
  /** Yearly income that return declared, where the file shows it. */
  income?: FiledIncome;
}
export interface FiledIncome {
  totalIncome?: number;
  salary?: number;
  savings?: number;
  deposit?: number;
  dividends?: number;
  /** Taxable income that is neither savings nor deposit interest nor dividend. */
  other?: number;
  dividendQuarters?: number[];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const PAN = /[A-Z]{3}P[A-Z][0-9]{4}[A-Z]/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** "2026" or "2026-27" as assessment year is the income of 2025-26. */
const fyOfAy = (ay: string) => {
  const y = Number(ay.slice(0, 4)) - 1;
  return y > 2000 && y < 2100 ? `${y}-${String(y + 1).slice(2)}` : undefined;
};

function natureOf(text: string): ItrEmployer["nature"] {
  const t = text.toLowerCase();
  if (/pension/.test(t)) return /central/.test(t) ? "PE" : /state/.test(t) ? "PESG" : /public/.test(t) ? "PEPS" : "PEO";
  return /central/.test(t) ? "CGOV" : /state/.test(t) ? "SGOV" : /public sector/.test(t) ? "PSU" : "OTH";
}
const NATURES: ItrEmployer["nature"][] = ["CGOV", "SGOV", "PSU", "PE", "PESG", "PEPS", "PEO", "OTH"];

/** Drops empty values, so that a later merge does not hide what another file knows. */
const known = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(typeof v === "number" && !v))) as Partial<T>;

/**
 * Reads a return JSON (from the offline utility, or KuberFloww's own) or the portal's pre-filled JSON.
 * The two write field names differently, so names are matched without regard to capitals.
 */
export function readItrJson(json: unknown): FiledReturn | null {
  type Obj = Record<string, unknown>;
  const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
  /** The first value under this name, nearest to the top. */
  const find = (from: unknown, name: string): unknown => {
    let level = [from];
    for (let depth = 0; level.length && depth < 12; depth++) {
      const next: unknown[] = [];
      for (const o of level) {
        if (Array.isArray(o)) next.push(...o);
        else if (isObj(o))
          for (const [k, v] of Object.entries(o)) {
            if (k.toLowerCase() === name.toLowerCase() && v !== null && v !== "") return v;
            next.push(v);
          }
      }
      level = next;
    }
    return undefined;
  };
  const text = (from: unknown, ...names: string[]) => {
    for (const n of names) {
      const v = find(from, n);
      if (typeof v === "string" || typeof v === "number") return String(v).trim();
    }
    return "";
  };
  const info = find(json, "PersonalInfo");
  if (!isObj(info)) return null;
  const name = find(info, "AssesseeName");
  const address = find(info, "Address");
  const salary = find(json, "Salaries");
  const first = Array.isArray(salary) ? salary[0] : undefined;
  const tds = find(json, "TDSonSalary");
  const deductor = Array.isArray(tds) ? tds[0] : undefined;
  const place = find(first, "AddressDetail");
  const nature = text(first, "NatureOfEmployment") || text(info, "EmployerCategory");
  const banks: ItrBank[] = [];
  const list = find(json, "AddtnlBankDetails");
  for (const b of Array.isArray(list) ? list : []) {
    const ifsc = text(b, "IFSCCode").toUpperCase();
    const accountNo = text(b, "BankAccountNo");
    if (!IFSC.test(ifsc) || !accountNo) continue;
    banks.push({
      ifsc,
      accountNo,
      bankName: text(b, "BankName") || ifsc.slice(0, 4),
      type: /^(CA|current)/i.test(text(b, "AccountType")) ? "CA" : "SB",
      refund: text(b, "UseForRefund").toLowerCase() === "true",
    });
  }
  const status = find(json, "FilingStatus");
  // ITR-1 and ITR-4 list other sources by a short code; ITR-2 and ITR-3 have a field for each.
  const amount = (...names: string[]) => {
    const t = text(json, ...names);
    return t === "" || !Number.isFinite(Number(t)) ? undefined : Number(t);
  };
  const sources = find(json, "OthersIncDtlsOthSrc");
  const coded = (codes: RegExp) =>
    (Array.isArray(sources) ? sources : [])
      .filter((r) => codes.test(text(r, "OthSrcNatureDesc")))
      .reduce((n, r) => n + (Number(text(r, "OthSrcOthAmount")) || 0), 0);
  const refund = amount("IntrstFrmIncmTaxRefund");
  const term = amount("IntrstFrmTermDeposit");
  const income: FiledIncome = Array.isArray(sources)
    ? { savings: coded(/^SAV$/), deposit: coded(/^(IFD|TAX)$/), dividends: coded(/^DIV$/), other: coded(/^(?!SAV$|IFD$|TAX$|DIV$)/) }
    : {
        savings: amount("IntrstFrmSavingBank"),
        deposit: term === undefined && refund === undefined ? undefined : (term ?? 0) + (refund ?? 0),
        dividends: amount("DividendGross"),
        other: amount("AnyOtherIncome"),
      };
  const dob = text(info, "DOB");
  const employer = known({
    name: text(first, "NameOfEmployer") || text(deductor, "EmployerOrDeductorOrCollecterName"),
    tan: (text(first, "TANofEmployer") || text(deductor, "TAN")).toUpperCase(),
    nature: NATURES.find((n) => n === nature.toUpperCase()) as ItrEmployer["nature"] | undefined,
    address: text(place, "AddrDetail"),
    city: text(place, "CityOrTownOrDistrict"),
    stateCode: text(place, "StateCode"),
    pin: Number(text(place, "PinCode")) || undefined,
  });
  return {
    fy: fyOfAy(text(json, "AssessmentYear")),
    pan: text(info, "PAN").toUpperCase() || undefined,
    // A revised return names the first one it corrects.
    ...(isObj(status) && /^[0-9]{15}$/.test(text(status, "ReceiptNo"))
      ? { ack: text(status, "ReceiptNo"), filedOn: text(status, "OrigRetFiledDate") || undefined }
      : {}),
    person: known({
      firstName: text(name, "FirstName"),
      middleName: text(name, "MiddleName"),
      lastName: text(name, "SurNameOrOrgName"),
      dob: /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : "",
      fatherName: text(find(json, "Verification"), "FatherName") || text(info, "FatherName"),
      flat: text(address, "ResidenceNo"),
      locality: text(address, "LocalityOrArea"),
      city: text(address, "CityOrTownOrDistrict"),
      stateCode: text(address, "StateCode"),
      pin: Number(text(address, "PinCode")),
      mobile: Number(text(address, "MobileNo")),
      email: text(address, "EmailAddress"),
    }),
    ...(Object.keys(employer).length ? { employer } : {}),
    banks,
    income: defined({ ...income, salary: amount("TotalGrossSalary", "GrossSalary"), totalIncome: amount("TotalIncome") }),
  };
}

/** Drops what a file does not say; a zero stays, because the return did say it. */
const defined = (o: FiledIncome): FiledIncome => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Income by head from the PDF of an ITR-1, and the total income from any acknowledgement. */
function incomeInPdf(lines: string[]): FiledIncome {
  const rupees = (s?: string) => (s === undefined ? undefined : Number(s.replace(/,/g, "")));
  const match = (re: RegExp, from = lines) => rupees(from.map((l) => l.match(re)?.[1]).find((m) => m !== undefined));
  const out: FiledIncome = {
    totalIncome: match(/^Total Income\s+1A\s+([\d,]+)$/),
    salary: match(/^B1\s+i\s+Gross Salary.*\s([\d,]+)$/),
  };
  const start = lines.findIndex((l) => /^B3\s+Income from Other Sources/i.test(l));
  const all = match(/^B3\s+Income from Other Sources.*\s([\d,]+)$/i);
  if (start < 0 || all === undefined) return defined(out);
  const end = lines.findIndex((l, i) => i > start && /^Gross Total Income/i.test(l));
  const part = lines.slice(start + 1, end < 0 ? start + 40 : end);
  const deposit = part.findIndex((l) => /Interest from Deposit/i.test(l));
  // A long name wraps around the row that holds the amount.
  const depositAmount = deposit < 0 ? 0 : (match(/\s{2,}([\d,]+)$/, part.slice(deposit, deposit + 2)) ?? 0);
  out.savings = match(/Interest from Saving.*\s{2,}([\d,]+)$/i, part) ?? 0;
  out.deposit = depositAmount;
  out.dividends = match(/^(?:\d+\s+)?Dividend\s{2,}([\d,]+)$/i, part) ?? 0;
  out.other = Math.max(0, all - out.savings - out.deposit - out.dividends);
  const quarters = part.flatMap((l) => l.match(/^\((?:i|ii|iii|iv|v)\)\s+(?:Up to|From) .*\s{2,}([\d,]+)$/)?.[1] ?? []).map((q) => rupees(q)!);
  if (quarters.length === 5) out.dividendQuarters = quarters;
  return defined(out);
}

/** Reads the text of a filed return's PDF or of its acknowledgement (ITR-V), as the portal prints them. */
export function readItrPdf(lines: string[]): FiledReturn | null {
  const all = lines.join("\n");
  if (!/INDIAN INCOME TAX RETURN/i.test(all)) return null;
  const top = lines.slice(0, 25).join("\n");
  const ay = [...top.matchAll(/\b(20\d{2})-(\d{2})\b/g)].find((m) => Number(m[1]) % 100 === Number(m[2]) - 1);
  const ack = all.match(/Acknowledgement Number\s*:?\s*([0-9]{15})\b/i)?.[1];
  const filed = all.match(/Date of filing\s*:?\s*(\d{1,2})-([A-Za-z]{3})-(\d{4})/i);
  const month = filed ? MONTHS.indexOf(filed[2]!.toLowerCase()) + 1 : 0;
  const cells = (l: string) => l.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
  const person: FiledReturn["person"] = {};
  const father = all.match(/son\s*\/\s*daughter of\s+([^]+?)\s+solemnly declare/i)?.[1];
  if (father) person.fatherName = father.replace(/\s+/g, " ").trim();

  // The acknowledgement prints name and address as running text between "Name" and "Status".
  const from = lines.findIndex((l) => /^Name\s{2,}\S/.test(l));
  const to = lines.findIndex((l, i) => i > from && /^Status\s{2,}/.test(l));
  if (from >= 0 && to > from && to - from < 8) {
    const name = cells(lines[from]!).slice(1).join(" ").split(/\s+/);
    if (name.length > 1) person.firstName = name.slice(0, -1).join(" ");
    person.lastName = name[name.length - 1];
    const address = lines.slice(from + 1, to).map((l) => l.replace(/^Address\b\s*/, "")).filter(Boolean).join(" ").replace(/-\s+/g, "-");
    const m = address.match(/^(.*),\s*([^,]+),\s*(\d{2})-[^,]+,\s*91-\s*India\s*,\s*([1-9]\d{5})$/i);
    if (m) {
      const parts = m[1]!.split(/,\s*/);
      Object.assign(person, {
        flat: parts[0]!.slice(0, 50),
        locality: (parts.slice(1).join(", ") || parts[0]!).slice(0, 50),
        city: m[2]!.trim(),
        stateCode: m[3],
        pin: Number(m[4]),
      });
    }
  }

  const employer: Partial<ItrEmployer> = {};
  const head = lines.findIndex((l) => /^Name of Employer\s{2,}Nature of Employer/i.test(l));
  if (head >= 0) {
    const row = cells(lines[head + 1] ?? "");
    const tan = row.find((c) => /^[A-Z]{4}[0-9]{5}[A-Z]$/.test(c));
    if (row.length >= 2 && tan) Object.assign(employer, { name: row[0], nature: natureOf(row[1]!), tan });
    for (let i = head + 2; i < head + 8 && i < lines.length; i++) {
      const c = cells(lines[i]!);
      const state = c[c.length - 2]?.match(/^(\d{2})-/)?.[1];
      if (!state || !/^[1-9]\d{5}$/.test(c[c.length - 1]!)) continue;
      const before = c.slice(0, -2);
      const above = lines[i - 1]!;
      const address = before.length > 1 ? before[0] : /Town\/City|Address of|Zip/i.test(above) ? "" : above.trim();
      Object.assign(employer, { city: before[before.length - 1], stateCode: state, pin: Number(c[c.length - 1]), ...(address ? { address } : {}) });
      break;
    }
  } else {
    const nature = all.match(/Nature of employment\s{2,}(.+)/i)?.[1];
    if (nature) employer.nature = natureOf(nature);
  }

  const banks: ItrBank[] = [];
  for (const l of lines) {
    const m = l.match(/^\d+\s{2,}([A-Z]{4}0[A-Z0-9]{6})\s{2,}(.+?)\s{2,}(\d{6,20})\s{2,}(Savings|Current)/i);
    if (m) banks.push({ ifsc: m[1]!, bankName: m[2]!, accountNo: m[3]!, type: /^c/i.test(m[4]!) ? "CA" : "SB" });
  }
  return {
    fy: ay ? fyOfAy(ay[1]!) : undefined,
    pan: all.match(PAN)?.[0],
    ...(ack && month ? { ack, filedOn: `${filed![3]}-${String(month).padStart(2, "0")}-${filed![1]!.padStart(2, "0")}` } : {}),
    person,
    ...(Object.keys(employer).length ? { employer } : {}),
    banks,
    income: incomeInPdf(lines),
  };
}

/** Joins what several files say, the newest year first. An address or a bank list is taken whole from one file. */
export function mergeReturns(files: FiledReturn[]): Omit<FiledReturn, "fy" | "ack" | "filedOn" | "income"> {
  const newest = [...files].sort((a, b) => (b.fy ?? "").localeCompare(a.fy ?? ""));
  // Names split differently in different files, so the parts of one name are not mixed either.
  const NAME = ["firstName", "middleName", "lastName"];
  const ADDRESS = ["flat", "locality", "city", "stateCode", "pin"];
  const has = (f: FiledReturn, keys: string[]) => keys.every((k) => k in f.person);
  const name = newest.find((f) => has(f, ["middleName", "lastName"])) ?? newest.find((f) => has(f, ["lastName"]));
  const home = newest.find((f) => has(f, ADDRESS));
  const person: Record<string, unknown> = {};
  for (const f of newest)
    for (const [k, v] of Object.entries(f.person)) {
      const only = NAME.includes(k) ? name : ADDRESS.includes(k) ? home : undefined;
      if (!(k in person) && (!only || only === f)) person[k] = v;
    }
  // An employer's details belong together: only files about the same TAN add to each other.
  const employers = newest.flatMap((f) => (f.employer ? [f.employer] : []));
  const tan = employers.find((e) => e.tan)?.tan;
  const employer = employers.filter((e) => !e.tan || e.tan === tan).reduceRight((all, e) => ({ ...all, ...e }), {} as Partial<ItrEmployer>);
  return {
    pan: newest.find((f) => f.pan)?.pan,
    person,
    ...(Object.keys(employer).length ? { employer } : {}),
    banks: newest.find((f) => f.banks.length)?.banks ?? [],
  };
}
