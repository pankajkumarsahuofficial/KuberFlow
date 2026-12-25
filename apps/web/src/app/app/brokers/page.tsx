"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { OwnerConflict } from "@/components/clear-data";
import GrowwApprove from "@/components/groww-approve";
import LoginId, { useLoginIds } from "@/components/login-id";
import BrokerKeys from "@/components/broker-keys";
import { Card, btnCls, ghostBtnCls } from "@/components/ui";
import UpstoxAnalyticsToken from "@/components/upstox-analytics-token";
import UpstoxDeviceFetch from "@/components/upstox-device-fetch";
import { db } from "@/lib/db";

type Id = "upstox" | "zerodha" | "groww" | "kotak";

interface Broker {
  id: Id;
  name: string;
  gets: string;
  /** Rows in broker_credentials that mean "set up". */
  keys: string[];
  setup: React.ReactNode;
  /** needs: broker_credentials row needed first; "" = always. */
  actions: { label: string; href: string; note: string; needs: string }[];
  file: string;
}

const BROKERS: Broker[] = [
  {
    id: "upstox",
    name: "Upstox",
    gets: "Current share and mutual fund holdings, plus trades of the last 3 financial years.",
    keys: ["upstox", "upstox_analytics"],
    setup: (
      <div className="flex flex-col gap-4">
        <div>
          <p className="mb-1 text-sm font-medium">Your Upstox API app (recommended)</p>
          <BrokerKeys broker="upstox" bare />
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Optional: Analytics Token</p>
          <UpstoxAnalyticsToken bare />
        </div>
      </div>
    ),
    actions: [
      { label: "Fetch Upstox holdings & trades", href: "/api/upstox/connect", note: "Log in on Upstox's own page; you come straight back. No fixed IP needed.", needs: "" },
    ],
    file: "Reports > Trade > Tradebook in the Upstox app or website.",
  },
  {
    id: "zerodha",
    name: "Zerodha",
    gets: "Current share and mutual fund (Coin) holdings, plus today's trades.",
    keys: ["zerodha"],
    setup: <BrokerKeys broker="zerodha" bare />,
    actions: [{ label: "Fetch Zerodha holdings & trades", href: "/api/zerodha/connect", note: "Log in on Zerodha's own Kite page; you come straight back.", needs: "zerodha" }],
    file: "console.zerodha.com > Reports > Tradebook (for older trades).",
  },
  {
    id: "groww",
    name: "Groww",
    gets: "Share holdings with the fetch button, and mutual funds from Groww's report file.",
    keys: ["groww"],
    setup: <BrokerKeys broker="groww" bare />,
    actions: [{ label: "Fetch Groww holdings", href: "/api/groww/sync", note: "Once a day Groww asks you to log in on its own page and approve; the fetch then runs by itself.", needs: "groww" }],
    file: "Groww > Profile > Reports: stock order history (trades), and Mutual Funds transactions Excel (upload on Mutual fund import).",
  },
  {
    id: "kotak",
    name: "Kotak Neo",
    gets: "Kotak's API needs your MPIN or TOTP, which Kuberflow never asks for, so use the file import.",
    keys: [],
    setup: null,
    actions: [],
    file: "Kotak Neo > Reports > Trade book, download CSV or Excel.",
  },
];

/** Whether an action's requirement is met. */
const can = (needs: string, saved: Set<string>) => !needs || saved.has(needs);

function resultMessage(id: Id, q: URLSearchParams): string | null {
  const st = q.get(id);
  if (!st || st === "other-owner" || st === "approve") return null;
  const reason = q.get("reason") ?? "unknown error";
  if (st === "not-configured") return "Save your API key in step 1 first.";
  if (st === "cancelled") return "Login was cancelled or expired. Please try again.";
  if (st === "error")
    return `Fetch failed (${reason}). Please try again, or use the file import.`;
  if (id === "upstox") {
    const h = q.get("holdings");
    const held =
      h === null ? "" : h === "failed" ? ` Holdings could not be read${q.get("hreason") ? ` (${q.get("hreason")})` : ""}.` : ` ${h} holdings updated on Portfolio.`;
    const tr = q.get("treason") ? ` Trades could not be read (${q.get("treason")}).` : "";
    const pnl =
      (q.get("pnl") ? ` Tax P&L saved in Tax records for FY ${q.get("pnl")}.` : "") +
      (q.get("pnlnone") ? ` Upstox shows no trades for FY ${q.get("pnlnone")}.` : "") +
      (q.get("pnlfailed") ? ` Tax P&L could not be read for FY ${q.get("pnlfailed")} (${q.get("pnlreason")}).` : "");
    return `Done. ${q.get("found") ?? 0} trades found, ${q.get("added") ?? 0} new added (the rest were already here).${held}${tr}${pnl}`;
  }
  if (id === "zerodha") return `Done. ${q.get("holdings") ?? 0} holdings updated, ${q.get("found") ?? 0} trades today, ${q.get("added") ?? 0} new added.`;
  return `Done. ${q.get("holdings") ?? 0} holdings updated (see Portfolio).`;
}

/** Groww's API has no mutual funds, so they come from its report, picked up on Sync everything. */
function GrowwFunds() {
  return (
    <div className="my-3">
      <p className="font-medium">Mutual funds</p>
      <p className="opacity-70">
        Groww does not send these to other apps. Download <b>Mutual Funds - Order history</b> (full period, Excel) and <b>Mutual Funds - Holdings statement</b>,
        then import both on Sync everything.
      </p>
      <div className="mt-1 flex flex-wrap gap-2">
        <a href="https://groww.in/user/profile/report" target="_blank" rel="noreferrer" className={ghostBtnCls}>
          1. Open Groww reports ↗
        </a>
        <Link href="/app/sync" className={ghostBtnCls}>
          2. Import on Sync everything
        </Link>
      </div>
    </div>
  );
}

const RESOLVED = {
  skip: "OK, nothing was added. The saved data is unchanged.",
  mine: "Noted. Tap the fetch button again to add this account next to the first one.",
  cleared: "Old data cleared. Tap the fetch button again to bring in the new account.",
};

export default function BrokersPage() {
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<Partial<Record<Id, string>>>({});
  const [conflict, setConflict] = useState<Id | null>(null);
  const [approve, setApprove] = useState<string | null>(null);
  const logins = useLoginIds();
  const [open, setOpen] = useState<Id | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const m: Partial<Record<Id, string>> = {};
    for (const b of BROKERS) {
      const t = resultMessage(b.id, q);
      if (t) m[b.id] = t;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the redirect result once
    setMsg(m);
    const other = BROKERS.find((b) => q.get(b.id) === "other-owner")?.id ?? null;
    setConflict(other);
    const needsApproval = q.get("groww") === "approve";
    if (needsApproval) setApprove(q.get("reason") ?? "no reason given");
    if (other || needsApproval || Object.keys(m).length) window.history.replaceState(null, "", window.location.pathname);
    void db()
      .from("broker_credentials")
      .select("broker")
      .then(({ data }) => setSaved(new Set((data ?? []).map((r) => r.broker as string))));
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Brokers</h1>
      <p className="text-sm opacity-80">
        Every broker works the same way: <b>1.</b> set it up once, <b>2.</b> fetch your data, <b>3.</b> import a file for anything the broker
        does not send. Your login always happens on the broker&apos;s own page. Kuberflow never asks for your broker password, PIN or TOTP, and
        never places orders.
      </p>
      {BROKERS.map((b) => {
        const ready = b.keys.some((k) => saved.has(k));
        const usable = b.actions.filter((a) => can(a.needs, saved));
        return (
          <Card
            key={b.id}
            title={b.name}
            right={
              <span className={`rounded-full px-2 py-0.5 text-xs ${b.keys.length === 0 ? "bg-black/5 dark:bg-white/10" : ready ? "bg-emerald-700 text-white" : "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100"}`}>
                {b.keys.length === 0 ? "File import only" : ready ? "Set up" : "Not set up"}
              </span>
            }
          >
            <p className="text-sm opacity-80">{b.gets}</p>
            <LoginId site={b.id} name={b.name} store={logins} />
            {conflict === b.id && (
              <OwnerConflict
                source={b.id}
                onResolved={(how) => {
                  setConflict(null);
                  setMsg((x) => ({ ...x, [b.id]: RESOLVED[how] }));
                }}
              />
            )}
            {b.id === "groww" && approve && <GrowwApprove reason={approve} />}
            {msg[b.id] && <p className="mt-2 text-sm font-medium">{msg[b.id]}</p>}
            <ol className="mt-3 flex flex-col gap-3 text-sm">
              <li>
                <p className="font-medium">1. Set up once</p>
                {b.setup ? (
                  <>
                    <button type="button" className={`${ghostBtnCls} mt-1`} onClick={() => setOpen(open === b.id ? null : b.id)}>
                      {open === b.id ? "Hide setup" : ready ? "Change setup" : "Start setup"}
                    </button>
                    {open === b.id && <div className="mt-3 rounded-lg border border-black/10 p-3 dark:border-white/10">{b.setup}</div>}
                  </>
                ) : (
                  <p className="opacity-70">Nothing to set up.</p>
                )}
              </li>
              <li>
                <p className="font-medium">2. Fetch your data</p>
                {b.actions.length === 0 && <p className="opacity-70">Not available for {b.name}.</p>}
                <div className="mt-1 flex flex-wrap gap-2">
                  {b.actions.map((a) =>
                    can(a.needs, saved) ? (
                      <a key={a.href} href={a.href} className={`${btnCls} inline-block`} title={a.note}>
                        {a.label}
                      </a>
                    ) : null,
                  )}
                </div>
                {b.actions.length > 0 && usable.length === 0 && <p className="opacity-70">Finish step 1 to see the fetch button.</p>}
                {usable.length > 0 && <p className="mt-1 text-xs opacity-60">{usable.map((a) => a.note).join(" ")} Running it again is safe: nothing is added twice.</p>}
                {b.id === "groww" && <GrowwFunds />}
                {b.id === "upstox" && saved.has("upstox_analytics") && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs underline">Fetch without login, using the Analytics Token (needs a fixed IP)</summary>
                    <UpstoxDeviceFetch onOtherOwner={() => setConflict("upstox")} />
                  </details>
                )}
              </li>
              <li>
                <p className="font-medium">3. Import a file (older trades)</p>
                <p className="opacity-70">{b.file}</p>
                <Link href="/app/portfolio/import" className="underline">
                  Go to Import trades
                </Link>
              </li>
            </ol>
          </Card>
        );
      })}
    </div>
  );
}
