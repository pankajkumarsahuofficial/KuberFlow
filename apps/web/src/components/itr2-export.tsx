"use client";

import {
  buildItr1_2026,
  buildItr2_2026,
  buildItr3_2026,
  buildItr4_2026,
  type PresumptiveBusiness,
  type Itr2Input,
  itrStateCode,
  type ItrEmployer,
  type Row112A,
  type TaxPaymentRow,
  type TaxResult,
} from "@kuberflow/core";
import { useEffect, useState } from "react";
import { Card, btnCls, inputCls } from "@/components/ui";
import { db, today } from "@/lib/db";
import type { TaxData } from "@/lib/tax-data";

/** Before details were kept per account they were under this key, shared by everyone using the browser. */
const OLD_KEY = "kuberflow.itr.details";
const keyFor = (userId: string) => `${OLD_KEY}.${userId}`;

/** Details the ITR needs that KuberFloww does not otherwise keep. Saved on this device only (no bank details). */
interface Saved {
  fatherName: string;
  flat: string;
  locality: string;
  pin: string;
  employerNature: ItrEmployer["nature"];
  employerAddress: string;
  employerCity: string;
  employerState: string;
  employerTan: string;
  bizName: string;
  bizCode: string;
  bizCash: string;
  profName: string;
  profCode: string;
  profCash: string;
}

const EMPTY: Saved = {
  fatherName: "",
  flat: "",
  locality: "",
  pin: "",
  employerNature: "SGOV",
  employerAddress: "",
  employerCity: "",
  employerState: "",
  employerTan: "",
  bizName: "",
  bizCode: "16019",
  bizCash: "",
  profName: "",
  profCode: "16019_1",
  profCash: "",
};

export type ItrFormName = "ITR-1" | "ITR-2" | "ITR-3" | "ITR-4";
const FORMS: [ItrFormName, string][] = [
  [
    "ITR-1",
    "ITR-1 (Sahaj): salary, one house, interest, LTCG up to ₹1.25 lakh",
  ],
  ["ITR-2", "ITR-2: capital gains, no business"],
  ["ITR-3", "ITR-3: business incl. F&O / intraday"],
  ["ITR-4", "ITR-4 (Sugam): presumptive business 44AD / 44ADA"],
];

const NATURE: [ItrEmployer["nature"], string][] = [
  ["CGOV", "Central Government"],
  ["SGOV", "State Government"],
  ["PSU", "Public sector undertaking"],
  ["PE", "Pensioner (central govt)"],
  ["PESG", "Pensioner (state govt)"],
  ["PEPS", "Pensioner (PSU)"],
  ["PEO", "Pensioner (others)"],
  ["OTH", "Private / others"],
];

interface Profile {
  full_name?: string | null;
  phone?: string | null;
  pan?: string | null;
  date_of_birth?: string | null;
  city?: string | null;
  state?: string | null;
}

export interface Itr2ExportProps {
  /** The form KuberFloww recommends; the user can pick another. */
  form: ItrFormName;
  fy: string;
  data: TaxData;
  regime: "new" | "old";
  tax: TaxResult;
  rows112A: Row112A[];
  stcgQ: number[];
  ltcgQ: number[];
  divQ: number[];
  /** TDS on dividend and interest. */
  otherTds: number;
  expenseRate: number;
}

export function Itr2Export(p: Itr2ExportProps) {
  const [saved, setSaved] = useState<Saved>(EMPTY);
  const [form, setForm] = useState<ItrFormName>(p.form);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [uid, setUid] = useState("");
  const [payments, setPayments] = useState<TaxPaymentRow[]>([]);
  const [bank, setBank] = useState({ ifsc: "", bankName: "", accountNo: "" });
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data: auth } = await db().auth.getUser();
        const own = auth.user ? localStorage.getItem(keyFor(auth.user.id)) : null;
        const old = localStorage.getItem(OLD_KEY);
        const oldDetails = old ? (JSON.parse(old) as Partial<Saved>) : {};
        // Old shared details are used only when their employer TAN matches this user's own Form 16.
        const oldIsMine = !!oldDetails.employerTan && p.data.form16.some((f) => f.tan === oldDetails.employerTan);
        const s: Saved = {
          ...EMPTY,
          ...(own ? (JSON.parse(own) as Partial<Saved>) : oldIsMine ? oldDetails : {}),
        };
        const tan = p.data.form16.find((f) => f.tan)?.tan;
        if (!s.employerTan && tan) s.employerTan = tan;
        const prof = auth.user
          ? await db()
              .from("profiles")
              .select("*")
              .eq("id", auth.user.id)
              .maybeSingle()
          : null;
        const pay = await db()
          .from("tax_payments")
          .select("paid_on,amount_paise,kind,challan")
          .eq("fy", p.fy);
        if (!live) return;
        setSaved(s);
        setUid(auth.user?.id ?? "");
        setEmail(auth.user?.email ?? "");
        setProfile((prof?.data as Profile) ?? {});
        setPayments(
          (
            (pay.data ?? []) as {
              paid_on: string;
              amount_paise: number;
              kind: string;
              challan: string | null;
            }[]
          ).map((r) => {
            // Challan text like "0510308 12/07/2025 00042": BSR code (7) and challan serial (up to 5 digits).
            const t = r.challan ?? "";
            const bsr = t.match(/\b([0-9]{7})\b/)?.[1] ?? "";
            const serial = Number(
              t.replace(bsr, "").match(/\b([0-9]{1,5})\b/)?.[1] ?? 0,
            );
            return {
              bsr,
              date: r.paid_on,
              challan: serial,
              amount: Number(r.amount_paise) / 100,
              kind: r.kind === "advance" ? "advance" : "self",
            };
          }),
        );
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [p.fy, p.data.form16]);

  function set<K extends keyof Saved>(k: K, v: Saved[K]) {
    const next = { ...saved, [k]: v };
    setSaved(next);
    if (uid) localStorage.setItem(keyFor(uid), JSON.stringify(next));
  }

  if (!profile) return null;

  const name = (profile.full_name ?? "").trim().split(/\s+/);
  const missing = [
    !profile.pan && "PAN",
    !profile.date_of_birth && "date of birth",
    !profile.full_name && "full name",
    !profile.phone && "mobile number",
    !profile.city && "city",
    !itrStateCode(profile.state ?? "") && "state",
  ].filter(Boolean) as string[];
  const hasSalary = p.data.input.salary > 0;

  function download() {
    setError(null);
    const d = p.data;
    const i = d.input;
    if (d.otherRealised.length > 0)
      return setError(
        "You sold gold, silver or overseas funds, or bonds, this year. This file cannot carry those gains yet, so please fill Schedule CG on the income tax website using the figures on this page.",
      );
    const stcgRows = d.realised.filter((g) => g.bucket === "STCG");
    const sale = stcgRows.reduce((n, g) => n + g.sellValue, 0);
    const cost = stcgRows.reduce((n, g) => n + g.buyValue, 0);
    const employerState = itrStateCode(
      saved.employerState || profile?.state || "",
    );
    const ifsc = bank.ifsc.trim().toUpperCase();
    const input: Itr2Input = {
      filingDate: today(),
      regime: p.regime,
      person: {
        firstName: name.length > 1 ? name.slice(0, -1).join(" ") : "",
        lastName: name[name.length - 1] ?? "",
        pan: (profile?.pan ?? "").toUpperCase(),
        dob: profile?.date_of_birth ?? "",
        fatherName: saved.fatherName,
        flat: saved.flat,
        locality: saved.locality,
        city: profile?.city ?? "",
        stateCode: itrStateCode(profile?.state ?? "") ?? "33",
        pin: Number(saved.pin) || 0,
        mobile:
          Number((profile?.phone ?? "").replace(/\D/g, "").slice(-10)) || 0,
        email,
      },
      bank:
        /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) && bank.accountNo.trim()
          ? {
              ifsc,
              bankName: bank.bankName.trim() || ifsc.slice(0, 4),
              accountNo: bank.accountNo.trim(),
              type: "SB",
            }
          : undefined,
      employer:
        hasSalary && d.form16[0]
          ? {
              name: d.form16[0].employer,
              tan: saved.employerTan.toUpperCase(),
              nature: saved.employerNature,
              address: saved.employerAddress,
              city: saved.employerCity || profile?.city || "",
              stateCode: employerState ?? "33",
            }
          : undefined,
      salary: {
        gross: i.salary,
        exempt: d.exemptAllowances,
        professionalTax: d.professionalTax,
        tds: d.tdsPaid,
      },
      interest: { savings: d.savingsInterest, deposit: d.depositInterest },
      dividends: d.dividends,
      dividendQuarters: p.divQ,
      stcg: {
        sale,
        cost,
        expenses: sale * p.expenseRate,
        gain: i.stcgEquity ?? 0,
      },
      stcgQuarters: p.stcgQ,
      ltcgRows: p.rows112A,
      ltcgQuarters: p.ltcgQ,
      debtMf: { sale: 0, cost: 0, gain: d.debtMfGain },
      rentNet: d.receipts.rent * 0.7,
      deductions: {
        sec80C: i.deductions?.sec80C ?? 0,
        sec80CCD1B: i.deductions?.sec80CCD1B ?? 0,
        sec80D: i.deductions?.sec80D ?? 0,
        sec80E: i.deductions?.sec80E ?? 0,
      },
      broughtForward: {
        stcl: i.broughtForward?.stcl ?? 0,
        ltcl: i.broughtForward?.ltcl ?? 0,
      },
      tax: p.tax,
      payments,
      otherTds: p.otherTds,
    };
    const intraday = d.realised.filter((g) => g.bucket === "INTRADAY");
    const num = (v: string) => Number(v.replace(/[^0-9.]/g, "")) || 0;
    const businesses: PresumptiveBusiness[] = [];
    if (d.receipts.business > 0 || num(saved.bizCash) > 0)
      businesses.push({
        section: "44AD",
        name: saved.bizName || "Business",
        code: saved.bizCode || "16019",
        digitalReceipts: d.receipts.business,
        cashReceipts: num(saved.bizCash),
        income: 0,
      });
    if (d.receipts.professional > 0 || num(saved.profCash) > 0)
      businesses.push({
        section: "44ADA",
        name: saved.profName || "Profession",
        code: saved.profCode || "16019_1",
        digitalReceipts: d.receipts.professional,
        cashReceipts: num(saved.profCash),
        income: 0,
      });
    const { json, warnings } =
      form === "ITR-1"
        ? buildItr1_2026(input)
        : form === "ITR-4"
          ? buildItr4_2026({ ...input, businesses })
          : form === "ITR-3"
            ? buildItr3_2026({
                ...input,
                business: {
                  fnoTurnover: d.fnoTurnover,
                  fnoNet: i.fnoIncome ?? 0,
                  fnoCharges:
                    d.charges.deductible.FUTURES + d.charges.deductible.OPTIONS,
                  intradayTurnover: intraday.reduce(
                    (n, g) => n + Math.abs(g.sellValue - g.buyValue),
                    0,
                  ),
                  intradayNet: i.intradayIncome ?? 0,
                  presumptive: i.businessIncome ?? 0,
                  bfNonSpec: i.broughtForward?.nonSpeculative ?? 0,
                  bfSpec: i.broughtForward?.speculative ?? 0,
                },
              })
            : buildItr2_2026(input);
    if (form !== p.form)
      warnings.unshift(
        `KuberFloww suggests ${p.form} for this data. Make sure ${form} fits this person before filing.`,
      );
    setWarnings(warnings);
    const blob = new Blob([JSON.stringify(json, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${form}_AY${Number(p.fy.slice(0, 4)) + 1}-${String(Number(p.fy.slice(0, 4)) + 2).slice(2)}_${(profile?.pan ?? "").toUpperCase()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const field = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    placeholder = "",
  ) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        className={inputCls}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );

  return (
    <Card title={`Download ${form} JSON (ready to file)`}>
      <label className="mb-3 flex flex-col gap-1 text-sm">
        Form to prepare (suggested: {p.form})
        <select
          className={inputCls}
          value={form}
          onChange={(e) => {
            setForm(e.target.value as ItrFormName);
            setWarnings(null);
          }}
        >
          {FORMS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
              {k === p.form ? " (suggested)" : ""}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm opacity-80">
        KuberFloww fills the official {form} JSON for AY{" "}
        {Number(p.fy.slice(0, 4)) + 1}-
        {String(Number(p.fy.slice(0, 4)) + 2).slice(2)} from your imported data,
        in the Income Tax Department&apos;s published format. Open it in the
        department&apos;s <strong>Offline Utility</strong>, check it, then
        upload it on the e-filing portal.
      </p>
      {missing.length > 0 && (
        <p className="mt-2 rounded-lg bg-amber-500/15 p-2 text-sm">
          Add your {missing.join(", ")} on the{" "}
          <a href="/app/profile" className="underline">
            Profile
          </a>{" "}
          page first.
        </p>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {field("Father's name", saved.fatherName, (v) => set("fatherName", v))}
        {field("PIN code", saved.pin, (v) =>
          set("pin", v.replace(/\D/g, "").slice(0, 6)),
        )}
        {field("Flat / house no.", saved.flat, (v) => set("flat", v))}
        {field("Area / locality", saved.locality, (v) => set("locality", v))}
        {hasSalary && (
          <>
            {field("Employer TAN (from Form 16)", saved.employerTan, (v) =>
              set("employerTan", v.toUpperCase()),
            )}
            <label className="flex flex-col gap-1 text-sm">
              Type of employer
              <select
                className={inputCls}
                value={saved.employerNature}
                onChange={(e) =>
                  set("employerNature", e.target.value as ItrEmployer["nature"])
                }
              >
                {NATURE.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            {field("Employer address", saved.employerAddress, (v) =>
              set("employerAddress", v),
            )}
            {field(
              "Employer city",
              saved.employerCity,
              (v) => set("employerCity", v),
              profile.city ?? "",
            )}
          </>
        )}
      </div>
      {form === "ITR-4" && (
        <>
          <p className="mt-4 text-sm font-medium">
            Presumptive business / profession
          </p>
          <p className="text-xs opacity-70">
            Receipts by bank and UPI come from your imported data (Bank import,
            category Business / Professional receipts). Add cash receipts here.
            Income is taken as 6% of digital and 8% of cash turnover (44AD) and
            50% of professional receipts (44ADA). Business codes are on the
            ITR-4 instructions page; check them in the Offline Utility.
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            {field("Business name (44AD)", saved.bizName, (v) =>
              set("bizName", v),
            )}
            {field("Business code", saved.bizCode, (v) => set("bizCode", v))}
            {field("Cash turnover ₹", saved.bizCash, (v) =>
              set("bizCash", v.replace(/[^0-9]/g, "")),
            )}
            {field("Profession name (44ADA)", saved.profName, (v) =>
              set("profName", v),
            )}
            {field("Profession code", saved.profCode, (v) =>
              set("profCode", v),
            )}
            {field("Cash receipts ₹", saved.profCash, (v) =>
              set("profCash", v.replace(/[^0-9]/g, "")),
            )}
          </div>
          <p className="mt-1 text-xs opacity-70">
            Digital receipts found: business ₹
            {p.data.receipts.business.toLocaleString("en-IN")}, profession ₹
            {p.data.receipts.professional.toLocaleString("en-IN")}.
          </p>
        </>
      )}
      <p className="mt-4 text-sm font-medium">
        Bank account for refund (not saved)
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        {field("IFSC", bank.ifsc, (v) =>
          setBank({ ...bank, ifsc: v.toUpperCase() }),
        )}
        {field("Bank name", bank.bankName, (v) =>
          setBank({ ...bank, bankName: v }),
        )}
        {field("Account number", bank.accountNo, (v) =>
          setBank({ ...bank, accountNo: v.replace(/\s/g, "") }),
        )}
      </div>
      <button
        className={`${btnCls} mt-4`}
        disabled={missing.length > 0}
        onClick={download}
      >
        Download {form} JSON
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {warnings && (
        <div className="mt-3 text-sm">
          <p className="font-medium">
            Downloaded.{" "}
            {warnings.length
              ? "Please check these in the Offline Utility:"
              : "Nothing else to check."}
          </p>
          <ul className="mt-1 list-disc pl-5">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      <ol className="mt-4 list-decimal pl-5 text-sm opacity-80">
        <li>
          Download the <strong>Offline Utility</strong> from{" "}
          <a
            className="underline"
            href="https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns"
            target="_blank"
            rel="noreferrer"
          >
            incometax.gov.in &gt; Downloads
          </a>{" "}
          and install it.
        </li>
        <li>
          Open it, choose {form}, then <em>Import / open JSON</em> and pick this
          file.
        </li>
        <li>
          Check every schedule, press <em>Validate</em> and{" "}
          <em>Calculate tax</em>, then save the JSON it creates.
        </li>
        <li>
          On the portal: e-File &gt; Income Tax Returns &gt; File Income Tax
          Return &gt; Offline mode, upload that JSON, then e-verify (Aadhaar
          OTP).
        </li>
      </ol>
    </Card>
  );
}
