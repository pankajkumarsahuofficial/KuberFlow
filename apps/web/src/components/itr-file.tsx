"use client";

import {
  buildItr1_2026,
  buildItr2_2026,
  buildItr3_2026,
  buildItr4_2026,
  checkItrTotals,
  ITR_STATE_CODES,
  LAST_REVISED_2026,
  validateSchema,
  type ItrBank,
  type ItrEmployer,
  type ItrFormName,
  type Row112A,
} from "@kuberflow/core";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Card, ErrorNote, Field, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { today } from "@/lib/db";
import { itrDetails, loadItrExtras, proofs80C, recordedReturns, readReturnFile, toItrInput, type ItrExtras, type Typed } from "@/lib/itr-data";
import type { TaxData } from "@/lib/tax-data";

/** Typed details stay on this device, per account. Bank accounts are never saved. */
const keyFor = (uid: string) => `kuberflow.itr.details.${uid}`;
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

const FORMS: Record<ItrFormName, { label: string; build: typeof buildItr1_2026 }> = {
  "ITR-1": { label: "ITR-1 (Sahaj): salary, house, interest, LTCG up to ₹1.25 lakh", build: buildItr1_2026 },
  "ITR-2": { label: "ITR-2: capital gains, no business", build: buildItr2_2026 },
  "ITR-3": { label: "ITR-3: business incl. F&O / intraday", build: buildItr3_2026 },
  "ITR-4": { label: "ITR-4 (Sugam): presumptive business 44AD / 44ADA", build: buildItr4_2026 },
};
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
const NO_BANK: ItrBank = { ifsc: "", bankName: "", accountNo: "", type: "SB" };
const goodBank = (b: ItrBank) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifsc) && /^[0-9A-Z]{5,20}$/i.test(b.accountNo);

export interface ItrFileProps {
  /** The form KuberFloww recommends; the user can pick another. */
  form: ItrFormName;
  fy: string;
  data: TaxData;
  regime: "new" | "old";
  rows112A: Row112A[];
  expenseRate: number;
}

function Notes({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  if (!items.length) return null;
  return (
    <div className={`mt-3 rounded-lg p-3 text-sm ${tone}`}>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

/** Prepares the return of AY 2026-27 as the JSON file the income tax portal takes. */
export function ItrFile(p: ItrFileProps) {
  const [extras, setExtras] = useState<ItrExtras | null>(null);
  const [typed, setTyped] = useState<Typed>({});
  const [editedBanks, setEditedBanks] = useState<ItrBank[] | null>(null);
  const [form, setForm] = useState<ItrFormName>(p.form);
  const [regime, setRegime] = useState(p.regime);
  const [schemas, setSchemas] = useState<Partial<Record<ItrFormName, Record<string, unknown>>>>({});
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(true);
  const [lowerOk, setLowerOk] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadItrExtras(p.fy, p.data)
      .then((x) => {
        if (!live) return;
        const saved = localStorage.getItem(keyFor(x.uid));
        setTyped(saved ? (JSON.parse(saved) as Typed) : {});
        setExtras(x);
        return recordedReturns(p.fy, x.profile).then((r) => {
          if (!live) return;
          setExtras((now) => ({ ...(now ?? x), returns: [...(now?.returns ?? []), ...r.returns], unread: r.unread }));
          setReading(false);
        });
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [p.fy, p.data]);

  // The department's own description of the form, to check the file before it is given out.
  useEffect(() => {
    if (schemas[form]) return;
    let live = true;
    fetch(`/itr-schema/itr${form.slice(4)}-ay2026-27.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Could not load the official format. Check the internet and reload."))))
      .then((s) => live && setSchemas((all) => ({ ...all, [form]: s })))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [form, schemas]);

  const details = useMemo(() => (extras ? itrDetails(p.fy, extras, p.data, typed) : null), [extras, typed, p.fy, p.data]);
  const banks = useMemo(() => editedBanks ?? (details?.banks.length ? details.banks : [NO_BANK]), [editedBanks, details]);
  const schema = schemas[form];
  const result = useMemo(() => {
    if (!extras || !details || !schema) return null;
    const input = toItrInput(p.data, extras, details, { fy: p.fy, regime, rows112A: p.rows112A, expenseRate: p.expenseRate, banks: banks.filter(goodBank) });
    const out = FORMS[form].build(input);
    const stop = [...out.stop];
    if (p.data.form16.length > 1)
      stop.push("There are Form 16s of more than one employer. This file can carry only one, so fill Schedule Salary in the Offline Utility or on the portal.");
    const warnings = [...out.warnings];
    if (form !== p.form) warnings.unshift(`KuberFloww suggests ${p.form} for this data. Make sure ${form} fits you before filing.`);
    if (p.data.unmatched > 0) warnings.unshift(`${p.data.unmatched} sales have no matching purchase, so the capital gains are not complete.`);
    return { ...out, stop, warnings, wrong: [...validateSchema(schema, out.json), ...checkItrTotals(out.json)] };
  }, [extras, details, schema, form, regime, banks, p]);

  if (error && !extras) return <ErrorNote error={error} />;
  if (!extras || !details) return <p className="text-sm opacity-60">Loading...</p>;

  const { get } = details;
  // Income below what the first return declared is nearly always data the app does not have yet.
  const lower = details.income.filter((r) => (r.filed ?? 0) > r.used + 1);
  const save = (more: Typed) => {
    const next = Object.fromEntries(Object.entries({ ...typed, ...more }).filter(([, v]) => v !== ""));
    setTyped(next);
    localStorage.setItem(keyFor(extras.uid), JSON.stringify(next));
  };
  // A change in one part of the address keeps the parts that came from a return.
  const address = ["flat", "locality", "city", "stateCode", "pin"];
  const set = (key: string) => (value: string) =>
    save({ ...(address.includes(key) ? Object.fromEntries(address.map((k) => [k, get(k)])) : {}), [key]: value });

  async function importFile(file: File) {
    setError(null);
    setSaid(null);
    try {
      const read = await readReturnFile(file, extras!.profile);
      setExtras({ ...extras!, returns: [read, ...extras!.returns] });
      if (read.banks.length) setEditedBanks(null);
      // Kept, so the numbers are still here on the next visit. Everything else comes back from Tax records.
      const { pin, stateCode, ...rest } = read.person;
      const keep: Typed = {};
      for (const k of ["fatherName", "flat", "locality", "city"] as const) if (rest[k]) keep[k] = rest[k]!;
      if (pin) keep.pin = String(pin);
      if (stateCode) keep.stateCode = stateCode;
      if (read.ack && read.fy === p.fy) Object.assign(keep, { ack: read.ack, ackDate: read.filedOn ?? "" });
      else if (read.fy && read.filedOn && read.fy !== p.fy) keep[`filed:${read.fy}`] = read.filedOn;
      save(keep);
      setSaid(`Read ${file.name}${read.fy ? ` (FY ${read.fy})` : ""}. The details below are filled from it.`);
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`);
    }
  }

  function download() {
    const blob = new Blob([JSON.stringify(result!.json, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${form}_AY2026-27_${(extras!.profile.pan ?? "").toUpperCase()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const text = (label: string, key: string, clean: (v: string) => string = (v) => v) => (
    <Field label={label}>
      <input className={inputCls} value={get(key)} onChange={(e) => set(key)(clean(e.target.value))} />
    </Field>
  );
  const date = (label: string, key: string, value = get(key)) => (
    <Field label={label}>
      <input type="date" className={inputCls} value={value} onChange={(e) => set(key)(e.target.value)} />
    </Field>
  );
  const choose = (label: string, key: string, options: [string, string][]) => (
    <Field label={label}>
      <select className={inputCls} value={get(key)} onChange={(e) => set(key)(e.target.value)}>
        <option value="">Choose</option>
        {options.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </Field>
  );
  const digits = (v: string) => v.replace(/\D/g, "");
  const upper = (v: string) => v.toUpperCase().replace(/\s/g, "");
  const STATES: [string, string][] = Object.entries(ITR_STATE_CODES).map(([n, c]) => [c, n]);
  const section = "mt-4 text-sm font-medium";
  const grid = "mt-2 grid gap-3 sm:grid-cols-2";

  const f = result?.figures;
  const old = regime === "old";
  const noTan = [...new Set(p.data.tdsRows.filter((r) => !r.tan).map((r) => r.deductor))];
  const lossYears = Object.keys(details.filedOn);
  const loans = extras.loans.filter((v) => v.loan.kind === "home" || v.loan.kind === "education");
  const profileGaps = [
    !extras.profile.pan && "PAN",
    !extras.profile.date_of_birth && "date of birth",
    !extras.profile.full_name && "full name",
    !extras.profile.phone && "mobile number",
  ].filter(Boolean);
  const business = form === "ITR-3" || form === "ITR-4";
  const setBank = (i: number, b: Partial<ItrBank>) => setEditedBanks(banks.map((x, n) => (n === i ? { ...x, ...b } : x)));
  const refundAt = Math.max(0, banks.findIndex((b) => b.refund));

  if (reading)
    return (
      <Card title="Your return (AY 2026-27)">
        <p className="text-sm opacity-70">Reading your earlier returns from Tax records. This can take half a minute.</p>
      </Card>
    );

  return (
    <Card title="Your return (AY 2026-27)">
      <p className="rounded-lg bg-sky-500/10 p-3 text-sm">
        {details.original ? (
          <>
            <strong>Revised return.</strong> You already filed for this year
            {details.original.date && ` on ${day(details.original.date)}`}, so this file corrects that return (section 139(5)).
            {today() <= LAST_REVISED_2026 && " It is free until 31 December 2026; after that there is a fee, and 31 March 2027 is the last day."}{" "}
            <button className="underline" onClick={() => save({ revised: "no" })}>
              I have not filed yet
            </button>
          </>
        ) : (
          <>
            <strong>First return for this year.</strong>{" "}
            <button className="underline" onClick={() => save({ revised: "yes" })}>
              I already filed and want to correct it
            </button>
          </>
        )}
      </p>
      {details.original && (
        <div className={grid}>
          {text("Acknowledgement number of the first return", "ack", (v) => digits(v).slice(0, 15))}
          {date("Filed on", "ackDate")}
        </div>
      )}

      <div className={grid}>
        <Field label={`Form (suggested: ${p.form})`}>
          <select className={inputCls} value={form} onChange={(e) => setForm(e.target.value as ItrFormName)}>
            {Object.entries(FORMS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tax regime">
          <select className={inputCls} value={regime} onChange={(e) => setRegime(e.target.value as "new" | "old")}>
            <option value="new">New (default)</option>
            <option value="old">Old</option>
          </select>
        </Field>
      </div>

      <p className="mt-4 text-sm font-medium">Income in this file</p>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full text-xs sm:text-sm">
          <thead className="text-left text-xs opacity-60">
            <tr>
              <th className="py-1 font-normal">Kind</th>
              <th className="px-1 text-right font-normal">In the app</th>
              {details.original && <th className="px-1 text-right font-normal">First return</th>}
              <th className="text-right font-normal">In this file ₹</th>
            </tr>
          </thead>
          <tbody>
            {details.income.map((r) => (
              <tr key={r.key} className="border-t border-black/5 dark:border-white/10">
                <td className="py-1">{r.label}</td>
                <td className="px-1 text-right tabular-nums">{inr(r.app)}</td>
                {details.original && <td className="px-1 text-right tabular-nums">{r.filed === undefined ? "" : inr(r.filed)}</td>}
                <td className="py-1 text-right">
                  <input
                    aria-label={`${r.label} in this file`}
                    inputMode="numeric"
                    className={`${inputCls} !w-20 !px-1 !py-1 text-right tabular-nums sm:!w-32`}
                    value={get(r.key) || String(Math.round(r.used))}
                    onChange={(e) => set(r.key)(digits(e.target.value))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lower.length > 0 && (
        <div className="mt-2 rounded-lg bg-amber-500/15 p-3 text-sm">
          <p>
            <strong>Lower than your first return:</strong> {lower.map((r) => `${r.label.toLowerCase()} by ${inr(r.filed! - r.used)}`).join(", ")}. If that
            income was real, leaving it out is under-reporting.
          </p>
          <button className={`${ghostBtnCls} mt-2`} onClick={() => save(Object.fromEntries(lower.map((r) => [r.key, String(r.filed)])))}>
            Use the first return&apos;s figures
          </button>
          <label className="mt-2 flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={lowerOk} onChange={(e) => setLowerOk(e.target.checked)} />
            I checked these with my papers or CA, and the lower figures are right
          </label>
        </div>
      )}

      {f && result.stop.length === 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {(
            [
              ["Total income", inr(f.totalIncome)],
              ["Tax, interest and fees", inr(f.due)],
              ["TDS and tax paid", inr(f.paid.total)],
              f.balance > 0 ? ["Still to pay", inr(f.balance)] : ["Refund for the year", inr(f.refund)],
              f.cy.used > 0 && ["Losses used this year", inr(f.cy.used)],
              f.bf.total > 0 && ["Earlier losses used", inr(f.bf.total)],
              f.carry.stcl + f.carry.ltcl > 0 && ["Capital loss left", inr(f.carry.stcl + f.carry.ltcl)],
              f.carry.business + f.carry.speculative > 0 && ["Business loss left", inr(f.carry.business + f.carry.speculative)],
            ].filter(Boolean) as [string, string][]
          ).map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs opacity-60">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {result && (
        <>
          <Notes title="This return cannot be filed like this" items={result.stop} tone="bg-red-500/15" />
          <Notes title="Still needed (fill below)" items={result.missing} tone="bg-amber-500/15" />
        </>
      )}
      {profileGaps.length > 0 && (
        <p className="mt-2 text-sm">
          Add your {profileGaps.join(", ")} on the{" "}
          <Link href="/app/profile" className="underline">
            Profile
          </Link>{" "}
          page.
        </p>
      )}
      {p.data.unsorted > 0 && (
        <p className="mt-3 rounded-lg bg-amber-500/15 p-3 text-sm">
          {inr(p.data.unsorted)} received this year has no income type yet, so it is not in the return.{" "}
          <Link href="/app/income" className="underline">
            Sort it first
          </Link>
          .
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className={btnCls} disabled={!result || result.stop.length > 0 || result.wrong.length > 0 || (lower.length > 0 && !lowerOk)} onClick={download}>
          Download {form} file
        </button>
        <label className={`${ghostBtnCls} cursor-pointer focus-within:ring-2`}>
          Import old return or pre-filled file
          <input
            type="file"
            accept=".json,.pdf"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void importFile(file);
            }}
          />
        </label>
      </div>
      {result && result.stop.length === 0 && (
        <p className="mt-2 text-sm">
          {result.wrong.length === 0
            ? "✓ The file fits the income tax department's official format, and its totals agree."
            : result.missing.length > 0
              ? "The file can be downloaded once the details above are filled."
              : "The file does not pass the official format yet:"}
        </p>
      )}
      {result && result.stop.length === 0 && result.missing.length === 0 && result.wrong.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {result.wrong.slice(0, 8).map((w) => (
            <li key={w} className="break-words">
              {w}
            </li>
          ))}
        </ul>
      )}
      <div aria-live="polite">
        {said && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{said}</p>}
        <ErrorNote error={error} />
      </div>
      {extras.unread.length > 0 && <p className="mt-2 text-xs opacity-70">Could not read from Tax records: {extras.unread.join(", ")}.</p>}
      {result && <Notes title="Check before filing" items={result.warnings} tone="bg-black/5 dark:bg-white/10" />}

      <details className="mt-4" open={(result?.missing.length ?? 0) > 0}>
        <summary className="cursor-pointer text-sm font-medium">Your details in the return</summary>
        <p className="mt-1 text-xs opacity-70">Filled from your earlier returns in Tax records, Form 16 and profile. What you change stays on this device.</p>

        <div className={grid}>
          {text("Father's name", "fatherName")}
          {text("Flat / house no.", "flat")}
          {text("Area / locality", "locality")}
          {text("City", "city")}
          {choose("State", "stateCode", STATES)}
          {text("PIN code", "pin", (v) => digits(v).slice(0, 6))}
        </div>

        <p className={section}>Bank accounts (all savings and current accounts of the year; not saved on this device)</p>
        {banks.map((b, i) => (
          <div key={i} className="mt-2 grid gap-2 rounded-lg border border-black/10 p-2 sm:grid-cols-4 dark:border-white/15">
            <Field label="IFSC">
              <input className={inputCls} value={b.ifsc} onChange={(e) => setBank(i, { ifsc: upper(e.target.value) })} />
            </Field>
            <Field label="Bank name">
              <input className={inputCls} value={b.bankName} onChange={(e) => setBank(i, { bankName: e.target.value })} />
            </Field>
            <Field label="Account number">
              <input className={inputCls} value={b.accountNo} onChange={(e) => setBank(i, { accountNo: upper(e.target.value) })} />
            </Field>
            <div className="flex flex-wrap items-center gap-3 text-sm sm:self-end sm:pb-2">
              <label className="flex items-center gap-1">
                <input type="radio" name="refund" checked={i === refundAt} onChange={() => setEditedBanks(banks.map((x, n) => ({ ...x, refund: n === i })))} />
                Refund here
              </label>
              {banks.length > 1 && (
                <button className="underline" onClick={() => setEditedBanks(banks.filter((_, n) => n !== i))}>
                  Remove
                </button>
              )}
            </div>
          </div>
        ))}
        <button className="mt-2 text-sm underline" onClick={() => setEditedBanks([...banks, NO_BANK])}>
          Add a bank account
        </button>

        {details.income[0]!.used > 0 && (
          <>
            <p className={section}>Employer</p>
            <div className={grid}>
              {text("Employer name", "employerName")}
              {text("Employer TAN (from Form 16)", "employerTan", upper)}
              {choose("Type of employer", "employerNature", NATURE)}
              {text("Employer address", "employerAddress")}
              {text("Employer city", "employerCity")}
              {choose("Employer state", "employerStateCode", STATES)}
              {text("Employer PIN code", "employerPin", (v) => digits(v).slice(0, 6))}
            </div>
          </>
        )}

        {noTan.length > 0 && (
          <>
            <p className={section}>TAN of those who cut TDS (Form 26AS)</p>
            <div className={grid}>{noTan.map((n) => <div key={n}>{text(n, `tan:${n}`, upper)}</div>)}</div>
          </>
        )}

        {lossYears.length > 0 && (
          <>
            <p className={section}>When you filed the returns with earlier losses</p>
            <div className={grid}>{lossYears.map((y) => <div key={y}>{date(`FY ${y}`, `filed:${y}`, details.filedOn[y])}</div>)}</div>
          </>
        )}

        {p.data.receipts.rent > 0 && (
          <>
            <p className={section}>House given on rent</p>
            <div className={grid}>
              {text("Tenant's name", "tenant")}
              {text("Address", "rentAddress")}
              {text("City", "rentCity")}
              {choose("State", "rentStateCode", STATES)}
              {text("PIN code", "rentPin", (v) => digits(v).slice(0, 6))}
            </div>
          </>
        )}

        {business && (
          <>
            <p className={section}>Business and profession</p>
            <p className="text-xs opacity-70">
              Receipts by bank and UPI come from your data: business {inr(p.data.receipts.business)}, profession {inr(p.data.receipts.professional)}. Add cash
              receipts here. Income is taken at the legal minimum: 6% of digital and 8% of cash turnover (44AD), 50% of professional receipts (44ADA).
            </p>
            <div className={grid}>
              {text("Business name (44AD)", "bizName")}
              {text("Business code", "bizCode")}
              {text("Cash turnover ₹", "bizCash", digits)}
              {text("Profession name (44ADA)", "profName")}
              {text("Profession code", "profCode")}
              {text("Professional receipts in cash ₹", "profCash", digits)}
            </div>
            <p className={section}>Business balances on 31 March 2026</p>
            <div className={grid}>
              {text("Money customers owe you ₹", "debtors", digits)}
              {text("Money you owe suppliers ₹", "creditors", digits)}
              {text("Stock ₹", "stock", digits)}
              {text("Cash ₹", "cash", digits)}
            </div>
          </>
        )}

        {old && (
          <>
            <p className={section}>Proof for old-regime deductions</p>
            <div className={grid}>
              {text("Rent you paid in the year ₹", "rentPaid", digits)}
              {choose("Rented home in Delhi, Mumbai, Kolkata or Chennai", "metro", [["yes", "Yes"], ["no", "No"]])}
              {proofs80C(extras, p.data).map((r) => (
                <div key={r.key}>{text(`Policy / account no.: ${r.label} (${inr(r.amount)})`, r.key)}</div>
              ))}
              {text("Health insurer", "insurer")}
              {text("Health policy number", "policyNo")}
              {text("PRAN (NPS)", "pran", (v) => digits(v).slice(0, 12))}
              {loans.map((v) => (
                <div key={v.loan.id} className="grid gap-3">
                  {text(`Lender: ${v.loan.name}`, `lender:${v.loan.id}`)}
                  {text(`Loan account no.: ${v.loan.name}`, `loanAc:${v.loan.id}`)}
                </div>
              ))}
              {business && text("Form 10-IEA acknowledgement number", "ieaAck", (v) => digits(v).slice(0, 15))}
              {business && date("Form 10-IEA filed on", "ieaDate")}
            </div>
          </>
        )}
      </details>

      <h3 className="mt-5 text-sm font-semibold">How to file</h3>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm opacity-90">
        <li>
          Compare the figures with your AIS and Form 26AS (
          <Link href="/app/ais" className="underline">
            Check AIS
          </Link>
          ).
        </li>
        <li>
          Install the <strong>Offline Utility</strong> from{" "}
          <a className="underline" href="https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns" target="_blank" rel="noreferrer">
            incometax.gov.in, Downloads
          </a>
          , choose {form} and import this file. Check every schedule, validate, and save the file it creates.
        </li>
        <li>
          Log in on the portal yourself: e-File &gt; Income Tax Returns &gt; File Income Tax Return &gt; AY 2026-27 &gt; Offline
          {details.original && " > 139(5) Revised return"}. Upload that file.
        </li>
        <li>E-verify within 30 days (Aadhaar OTP). Without it the return counts as not filed.</li>
      </ol>
      <p className="mt-3 text-xs opacity-70">
        Not for you if you have foreign shares, accounts or income, are a company director, hold unlisted shares, or are not an ordinary resident: this file
        says you are none of these. This is a preparation aid, not tax advice; for large amounts or doubts ask a CA.
      </p>
    </Card>
  );
}
