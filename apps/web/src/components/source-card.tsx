"use client";

import { RECORD_KINDS } from "@kuberflow/core";
import Link from "next/link";
import { useState } from "react";
import BrokerKeys from "@/components/broker-keys";
import { OwnerConflict } from "@/components/clear-data";
import GrowwApprove from "@/components/groww-approve";
import LoginId, { type useLoginIds } from "@/components/login-id";
import { btnCls, ghostBtnCls } from "@/components/ui";
import UpstoxAnalyticsToken from "@/components/upstox-analytics-token";
import UpstoxDeviceFetch from "@/components/upstox-device-fetch";
import { sourceDates, SOURCES, type CardId, type DataStatus } from "@/lib/data-status";
import type { LoginSite } from "@/lib/saved-data";
import type { RecordFile } from "@/lib/tax-records";

export interface SourceGroup {
  title: string;
  cards: SourceCardInfo[];
}
interface SourceCardInfo {
  id: CardId;
  name: string;
  login?: LoginSite;
  /** Brokers whose data can be fetched after an API key is saved here. */
  api?: "upstox" | "zerodha" | "groww";
  /** Works without a key of one's own. */
  noKey?: boolean;
  /** Days after which the data counts as old. The same limits as on Double check. */
  maxAge: number;
  /** Kinds of stored Tax records that belong here, for logins that may use them. */
  records?: string[];
}

export const GROUPS: SourceGroup[] = [
  {
    title: "Brokers and mutual funds",
    cards: [
      { id: "upstox", name: "Upstox", login: "upstox", api: "upstox", noKey: true, maxAge: 35 },
      { id: "groww", name: "Groww", login: "groww", api: "groww", maxAge: 35 },
      { id: "zerodha", name: "Zerodha", login: "zerodha", api: "zerodha", maxAge: 35 },
      { id: "kotak", name: "Kotak Neo", login: "kotak", maxAge: 35 },
      { id: "cas", name: "All mutual funds (CAS)", maxAge: 35 },
      { id: "demat", name: "Demat statement (NSDL/CDSL)", maxAge: 35 },
    ],
  },
  {
    title: "Salary and income tax",
    cards: [
      { id: "ekosh", name: "CG e-Kosh salary", login: "ekosh", maxAge: 45, records: ["salary"] },
      { id: "incometax", name: "Income tax portal: AIS, 26AS, returns", login: "incometax", maxAge: 125, records: ["ais", "26as", "itr", "ack", "intimation"] },
      { id: "form16", name: "Form 16", maxAge: 400 },
    ],
  },
  { title: "Bank", cards: [{ id: "bank", name: "Bank statement", maxAge: 35 }] },
];

/** What the broker's own page sent back after a fetch, from the address the user returned to. */
export interface FetchResult {
  message?: string;
  /** The account looks like another person's. */
  conflict?: boolean;
  /** Groww wants today's approval; its reason. */
  approve?: string;
}

export function fetchResult(id: string, q: URLSearchParams): FetchResult | null {
  const st = q.get(id);
  if (!st) return null;
  if (st === "other-owner") return { conflict: true };
  const reason = q.get("reason");
  if (st === "approve") return { approve: reason ?? "no reason given" };
  if (st === "not-configured") return { message: "Save your API key below first." };
  if (st === "cancelled") return { message: "Login was cancelled or expired. Please try again." };
  if (st === "error") return { message: `Fetch failed (${reason ?? "unknown error"}). Please try again, or use a file.` };
  const n = (k: string) => q.get(k) ?? 0;
  if (id === "zerodha") return { message: `Done. ${n("holdings")} holdings updated, ${n("found")} trades today, ${n("added")} new added.` };
  if (id === "groww") return { message: `Done. ${n("holdings")} holdings updated.` };
  const h = q.get("holdings");
  return {
    message: [
      `Done. ${n("found")} trades found, ${n("added")} new added (the rest were already here).`,
      h === "failed" ? `Holdings could not be read${q.get("hreason") ? ` (${q.get("hreason")})` : ""}.` : h !== null && `${h} holdings updated.`,
      q.get("treason") && `Trades could not be read (${q.get("treason")}).`,
      q.get("pnl") && `Tax P&L saved in Tax records for FY ${q.get("pnl")}.`,
      q.get("pnlnone") && `Upstox shows no trades for FY ${q.get("pnlnone")}.`,
      q.get("pnlfailed") && `Tax P&L could not be read for FY ${q.get("pnlfailed")} (${q.get("pnlreason")}).`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

const RESOLVED = {
  skip: "OK, nothing was added. The saved data is unchanged.",
  mine: "Noted. Tap Fetch again to add this account next to the first one.",
  cleared: "Old data cleared. Tap Fetch again to bring in the new account.",
};

const nice = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** One place data comes from: how fresh it is, the button that gets it, and everything needed to set it up. */
export default function SourceCard({
  card,
  status,
  now,
  logins,
  records,
  result,
  onKeys,
}: {
  card: SourceCardInfo;
  status: DataStatus;
  now: number;
  logins: ReturnType<typeof useLoginIds>;
  /** Stored files; null when this login has none. */
  records: RecordFile[] | null;
  result: FetchResult | null;
  /** An API key was saved or removed. */
  onKeys: () => void;
}) {
  const [open, setOpen] = useState(result !== null);
  const [conflict, setConflict] = useState(result?.conflict ?? false);
  const [message, setMessage] = useState(result?.message ?? null);

  const sources = SOURCES.filter((s) => s.card === card.id);
  const dates = sources.map((s) => {
    const { when, till } = sourceDates(s, status);
    // Fund trades are kept together whatever file they came from, so on another card they prove nothing.
    return { s, when, till: when || card.id === "cas" || !s.till?.includes("trades:cas") ? till : undefined };
  });
  const kinds = RECORD_KINDS.filter((k) => card.records?.includes(k.id));
  const files = kinds.flatMap((k) => {
    const f = records?.filter((r) => k.file.test(r.name)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    return f ? [{ label: k.label, file: f }] : [];
  });
  const when = dates.flatMap((d) => d.when ?? []).sort().pop();
  const till = dates.flatMap((d) => d.till ?? []).sort().pop();
  const old = when !== undefined && now - new Date(when).getTime() > card.maxAge * 86_400_000;
  const fetchable = sources.find((s) => s.fetch && (!s.fetch.needs || status.keys.has(s.fetch.needs)))?.fetch;
  const site = sources.find((s) => s.open)?.open;
  const pages = [...new Map(sources.flatMap((s) => s.pages)).entries()];
  const hasKey = card.api !== undefined && status.keys.has(card.api);

  return (
    <li id={card.id} className="scroll-mt-4 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="font-medium">{card.name}</h3>
          <p className={`text-xs ${!when && !till ? "opacity-70" : old ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>
            {when ? `${old ? "Old: last" : "Last"} updated ${nice(when)}${till ? `, data till ${nice(till)}` : ""}` : till ? `Data till ${nice(till)}` : "Nothing here yet"}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {fetchable && (
            <a href={fetchable.href} className={btnCls}>
              Fetch
            </a>
          )}
          {site && (
            <a href={site.href} target="_blank" rel="noreferrer" className={ghostBtnCls}>
              {site.label} ↗
            </a>
          )}
        </div>
      </div>

      {message && (
        <p role="status" className="mt-2 rounded-lg bg-emerald-600/10 p-2 text-sm">
          {message}
        </p>
      )}
      {conflict && (
        <OwnerConflict
          source={card.id}
          onResolved={(how) => {
            setConflict(false);
            setMessage(RESOLVED[how]);
          }}
        />
      )}
      {result?.approve && <GrowwApprove reason={result.approve} />}

      <details className="mt-1 text-sm" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer py-1 text-xs underline opacity-80">{card.api ? "Steps, login ID and API key" : card.login ? "Steps and login ID" : "Steps"}</summary>
        <div className="mt-1 flex flex-col gap-3 rounded-lg border border-black/10 p-3 dark:border-white/10">
          <ul className="flex flex-col gap-2">
            {dates.map(({ s, when, till }) => (
              <li key={s.name}>
                {sources.length > 1 && <p className="font-medium">{s.name.replace(/^Groww: /, "")}</p>}
                <p className="opacity-80">{s.what}.</p>
                {s.steps && <p className="text-xs opacity-70">{s.steps} Then choose the file above.</p>}
                {sources.length > 1 && when && (
                  <p className="text-xs opacity-70">
                    Updated {nice(when)}
                    {till && `, data till ${nice(till)}`}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {files.length > 0 && (
            <div>
              <p className="font-medium">Files in Tax records</p>
              <ul className="text-xs opacity-80">
                {files.map(({ label, file }) => (
                  <li key={label}>
                    {label}: newest is of FY {file.fy}, added {nice(file.updatedAt)}
                  </li>
                ))}
              </ul>
              <p className="text-xs opacity-70">New e-Kosh and AIS files there are read by themselves when the app opens.</p>
            </div>
          )}
          <p className="text-xs">
            <span className="opacity-70">Shows on: </span>
            {pages.map(([href, label], i) => (
              <span key={href}>
                {i > 0 && ", "}
                <Link href={href} className="underline">
                  {label}
                </Link>
              </span>
            ))}
          </p>
          {card.login && <LoginId site={card.login} name={card.id === "incometax" ? "Income tax portal" : card.id === "ekosh" ? "CG e-Kosh" : card.name} store={logins} />}
          {card.api && (
            <details open={!hasKey && !card.noKey && card.id !== "groww"}>
              <summary className="cursor-pointer font-medium">{hasKey ? "API key: saved" : card.id === "groww" ? "Optional: fetch shares with a paid Groww API key" : "API key, for fetching without a file"}</summary>
              <div className="mt-2">
                <BrokerKeys broker={card.api} bare onSaved={onKeys} />
              </div>
            </details>
          )}
          {card.id === "upstox" && (
            <details>
              <summary className="cursor-pointer font-medium">Optional: fetch without login (needs a fixed IP)</summary>
              <div className="mt-2 flex flex-col gap-3">
                {status.keys.has("upstox_analytics") && <UpstoxDeviceFetch onOtherOwner={() => setConflict(true)} />}
                <UpstoxAnalyticsToken bare onSaved={onKeys} />
              </div>
            </details>
          )}
        </div>
      </details>
    </li>
  );
}
