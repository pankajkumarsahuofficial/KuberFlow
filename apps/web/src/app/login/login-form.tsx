"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export const CONSENT_VERSION = "2026-12-v1";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        data: { consent_version: CONSENT_VERSION },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setBusy(false);
    if (error) setError(error.message);
    else setStep("code");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (error || !data.user) {
      setBusy(false);
      setError(
        error && /expired|invalid/i.test(error.message)
          ? "This code is wrong or has expired. Use the code from the latest email, or tap Change email to get a new one."
          : (error?.message ?? "That code is incorrect"),
      );
      return;
    }
    await supabase
      .from("profiles")
      .update({ consent_at: new Date().toISOString(), consent_version: CONSENT_VERSION })
      .eq("id", data.user.id);
    await supabase.from("audit_log").insert({ user_id: data.user.id, action: "login" });
    // Only pages of the app itself, never another site.
    const next = new URLSearchParams(window.location.search).get("next") ?? "";
    router.replace(/^\/app(\/|\?|$)/.test(next) ? next : "/app");
    router.refresh();
  }

  const input = "w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 dark:border-white/20";
  const button = "w-full rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white disabled:opacity-50";

  if (step === "code") {
    return (
      <form onSubmit={verify} className="flex flex-col gap-3">
        <p className="rounded-lg bg-emerald-600/10 p-3 text-sm">
          We have sent a sign-in code to <b>{email}</b>. Enter the code from the email below, or tap the link in it. Not in your inbox? Check the Spam and
          Promotions folders, and mark it &quot;Not spam&quot;. Wait a minute before asking for a new code; only the latest code works.
        </p>
        <input
          className={`${input} tracking-[0.4em]`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          placeholder="Code"
          required
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className={button} disabled={busy || code.length < 6}>
          Verify
        </button>
        <button type="button" className="text-sm underline opacity-70" onClick={() => setStep("email")}>
          Change email
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={sendCode} className="flex flex-col gap-3">
      <input
        className={input}
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        required
      />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
        <span>
          I understand that KuberFloww will keep my financial data only for tracking and tax calculation. I can
          download or delete my data at any time.
        </span>
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button className={button} disabled={busy || !consent}>
        Email me a login code
      </button>
    </form>
  );
}
