"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AndroidAppButton, AndroidAppHelp } from "@/components/android-app";
import { Card, ErrorNote, btnCls, inputCls } from "@/components/ui";
import { db } from "@/lib/db";
import { deleteAllRecords } from "@/lib/tax-records";
import { ClearDataCard } from "@/components/clear-data";
import DeviceLockSettings from "@/components/device-lock-settings";
import EmailRemindersSetting from "@/components/email-reminders-setting";
import ShareWithSupportSetting from "@/components/share-with-support-setting";

const TABLES = [
  "profiles",
  "accounts",
  "categories",
  "transactions",
  "recurring_rules",
  "payslips",
  "trades",
  "dividends",
  "tax_deductions",
  "goals",
  "holding_prices",
  "fy_charges",
  "loans",
  "loan_prepayments",
  "past_losses",
  "form16",
  "tax_payments",
  "statement_holdings",
  "rebalance_steps",
  "assets",
  "insurance_policies",
  "imports",
  "data_owners",
  "login_ids",
];

export default function SettingsPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function exportAll() {
    setBusy(true);
    setError(null);
    try {
      const out: Record<string, unknown[]> = {};
      for (const t of TABLES) {
        const rows: unknown[] = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await db()
            .from(t)
            .select("*")
            .range(from, from + 999);
          if (error) throw new Error(`${t}: ${error.message}`);
          rows.push(...data);
          if (data.length < 1000) break;
        }
        out[t] = rows;
      }
      const blob = new Blob(
        [
          JSON.stringify(
            { exported_at: new Date().toISOString(), ...out },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `kuberfloww-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    try {
      // Stored files are not removed by the database when the account goes, so they go first.
      await deleteAllRecords();
    } catch (e) {
      setBusy(false);
      return setError((e as Error).message);
    }
    const { error } = await db().rpc("delete_my_account");
    if (error) {
      setBusy(false);
      return setError(error.message);
    }
    for (const k of Object.keys(localStorage))
      if (k.startsWith("kuberflow.")) localStorage.removeItem(k);
    await db().auth.signOut();
    router.replace("/");
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Settings and privacy</h1>
      <Card title="Broker connections">
        <p className="text-sm opacity-80">
          API keys and tokens for Upstox, Zerodha and Groww are now on the{" "}
          <Link href="/app/brokers" className="underline">
            Brokers
          </Link>{" "}
          page.
        </p>
      </Card>
      <ErrorNote error={error} />
      <div className="app:hidden">
        <Card title="Android app">
          <div className="flex flex-col items-start gap-2">
            <AndroidAppButton />
            <AndroidAppHelp />
          </div>
        </Card>
      </div>
      <DeviceLockSettings />
      <EmailRemindersSetting />
      <ShareWithSupportSetting />
      <Card title="Download your data">
        <p className="mb-2 text-sm opacity-80">
          All your data (entries, trades, salary, goals) in one JSON file. This
          is your right under the DPDP Act.
        </p>
        <button className={btnCls} disabled={busy} onClick={exportAll}>
          {busy ? "Preparing..." : "Data download"}
        </button>
      </Card>
      <ClearDataCard />
      <Card title="Delete account">
        <p className="mb-2 text-sm opacity-80">
          This permanently deletes your account and all your data. It cannot be
          undone. Please download your data first. To confirm, type{" "}
          <b>DELETE</b> below.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            className={`${inputCls} w-40`}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="DELETE"
          />
          <button
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            disabled={busy || confirm !== "DELETE"}
            onClick={deleteAccount}
          >
            Account delete
          </button>
        </div>
      </Card>
    </div>
  );
}
