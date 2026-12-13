"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, ErrorNote, Field, btnCls, inputCls } from "@/components/ui";
import { db } from "@/lib/db";

type Profile = {
  full_name: string;
  phone: string;
  pan: string;
  date_of_birth: string;
  employer: string;
  city: string;
  state: string;
  residential_status: string;
  is_salaried: boolean;
  tax_regime: string;
  primary_brokers: string[];
};

const EMPTY: Profile = {
  full_name: "",
  phone: "",
  pan: "",
  date_of_birth: "",
  employer: "",
  city: "",
  state: "",
  residential_status: "resident",
  is_salaried: true,
  tax_regime: "new",
  primary_brokers: [],
};

const BROKERS = ["Upstox", "Zerodha", "Groww", "Kotak Neo", "Angel One", "Other"];

const STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand",
  "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan",
  "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

function ageOn(dob: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const d = new Date(dob);
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age--;
  return age;
}

export default function ProfilePage() {
  const [p, setP] = useState<Profile>(EMPTY);
  const [email, setEmail] = useState("");
  const [joined, setJoined] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data: auth } = await db().auth.getUser();
      if (!auth.user) return;
      setEmail(auth.user.email ?? "");
      const { data, error } = await db().from("profiles").select("*").eq("id", auth.user.id).maybeSingle();
      if (error) setError(/column|schema cache/i.test(error.message) ? "Profile is being set up. Please try again in a few minutes." : error.message);
      if (data) {
        setJoined(data.created_at ? new Date(data.created_at).toLocaleDateString("en-IN") : "");
        setP({
          full_name: data.full_name ?? "",
          phone: data.phone ?? "",
          pan: data.pan ?? "",
          date_of_birth: data.date_of_birth ?? "",
          employer: data.employer ?? "",
          city: data.city ?? "",
          state: data.state ?? "",
          residential_status: data.residential_status ?? "resident",
          is_salaried: data.is_salaried ?? true,
          tax_regime: data.tax_regime ?? "new",
          primary_brokers: data.primary_brokers ?? [],
        });
      }
      setLoaded(true);
    })();
  }, []);

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => {
    setP((old) => ({ ...old, [k]: v }));
    setMsg(null);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const pan = p.pan.trim().toUpperCase();
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return setError("PAN should look like ABCDE1234F.");
    const phone = p.phone.replace(/[\s-]/g, "");
    if (phone && !/^(\+91)?[6-9]\d{9}$/.test(phone)) return setError("Enter a 10-digit Indian mobile number.");
    setBusy(true);
    const { data: auth } = await db().auth.getUser();
    if (!auth.user) return setBusy(false);
    const { error } = await db()
      .from("profiles")
      .upsert({
        id: auth.user.id,
        full_name: p.full_name.trim() || null,
        phone: phone || null,
        pan: pan || null,
        date_of_birth: p.date_of_birth || null,
        employer: p.employer.trim() || null,
        city: p.city.trim() || null,
        state: p.state || null,
        residential_status: p.residential_status,
        is_salaried: p.is_salaried,
        tax_regime: p.tax_regime,
        primary_brokers: p.primary_brokers,
        updated_at: new Date().toISOString(),
      });
    setBusy(false);
    if (error) return setError(error.message);
    setP((old) => ({ ...old, pan, phone }));
    setMsg("Profile saved.");
  }

  const age = ageOn(p.date_of_birth);
  const initials = (p.full_name || email).trim().split(/\s+/).map((w) => w[0]?.toUpperCase() ?? "").slice(0, 2).join("");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-700 text-xl font-semibold text-white">{initials || "?"}</div>
        <div>
          <h1 className="text-2xl font-semibold">{p.full_name || "Your profile"}</h1>
          <p className="text-sm opacity-70">
            {email}
            {joined && ` · Member since ${joined}`}
          </p>
        </div>
      </div>

      <ErrorNote error={error} />
      {loaded && (
        <form onSubmit={save} className="flex flex-col gap-4">
          <Card title="Personal details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name (as on PAN)">
                <input className={inputCls} value={p.full_name} onChange={(e) => set("full_name", e.target.value)} />
              </Field>
              <Field label="Email (used to log in)">
                <input className={`${inputCls} opacity-60`} value={email} disabled />
              </Field>
              <Field label="Mobile number">
                <input className={inputCls} inputMode="tel" placeholder="98XXXXXXXX" value={p.phone} onChange={(e) => set("phone", e.target.value)} />
              </Field>
              <Field label={`Date of birth${age !== null ? ` (age ${age})` : ""}`}>
                <input type="date" className={inputCls} value={p.date_of_birth} onChange={(e) => set("date_of_birth", e.target.value)} />
              </Field>
              <Field label="City">
                <input className={inputCls} value={p.city} onChange={(e) => set("city", e.target.value)} />
              </Field>
              <Field label="State">
                <select className={inputCls} value={p.state} onChange={(e) => set("state", e.target.value)}>
                  <option value="">Select</option>
                  {STATES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          <Card title="Tax details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="PAN">
                <input
                  className={`${inputCls} uppercase`}
                  maxLength={10}
                  placeholder="ABCDE1234F"
                  value={p.pan}
                  onChange={(e) => set("pan", e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="Residential status">
                <select className={inputCls} value={p.residential_status} onChange={(e) => set("residential_status", e.target.value)}>
                  <option value="resident">Resident</option>
                  <option value="rnor">Resident but not ordinarily resident</option>
                  <option value="nri">Non-resident (NRI)</option>
                </select>
              </Field>
              <Field label="Income type">
                <select className={inputCls} value={p.is_salaried ? "yes" : "no"} onChange={(e) => set("is_salaried", e.target.value === "yes")}>
                  <option value="yes">Salaried</option>
                  <option value="no">Not salaried (business, profession or other)</option>
                </select>
              </Field>
              <Field label="Employer">
                <input className={inputCls} value={p.employer} onChange={(e) => set("employer", e.target.value)} disabled={!p.is_salaried} />
              </Field>
              <Field label="Preferred tax regime">
                <select className={inputCls} value={p.tax_regime} onChange={(e) => set("tax_regime", e.target.value)}>
                  <option value="new">New regime</option>
                  <option value="old">Old regime</option>
                </select>
              </Field>
            </div>
            <p className="mt-2 text-xs opacity-60">
              Not sure which regime? <Link href="/app/tax" className="underline">My tax</Link> compares both for you.
            </p>
          </Card>

          <Card title="Brokers you use">
            <div className="flex flex-wrap gap-2">
              {BROKERS.map((b) => {
                const on = p.primary_brokers.includes(b);
                return (
                  <button
                    type="button"
                    key={b}
                    onClick={() => set("primary_brokers", on ? p.primary_brokers.filter((x) => x !== b) : [...p.primary_brokers, b])}
                    className={`rounded-full border px-3 py-1 text-sm ${on ? "border-emerald-700 bg-emerald-700 text-white" : "border-black/15 dark:border-white/20"}`}
                  >
                    {b}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs opacity-60">
              Connect a broker or save its API key in <Link href="/app/settings" className="underline">Settings</Link>.
            </p>
          </Card>

          <div className="flex items-center gap-3">
            <button className={btnCls} disabled={busy}>
              {busy ? "Saving…" : "Save profile"}
            </button>
            {msg && <span className="text-sm text-emerald-700 dark:text-emerald-400">{msg}</span>}
          </div>
          <p className="text-xs opacity-60">
            Your details are visible only to you and are used to fill your tax summary and ITR help. To download or delete all your data, go to{" "}
            <Link href="/app/settings" className="underline">Settings</Link>.
          </p>
        </form>
      )}
    </div>
  );
}
