"use client";

import { useEffect, useState } from "react";
import { db } from "@/lib/db";

export type TicketKind = "complaint" | "feedback";
export type TicketStatus = "open" | "in_progress" | "resolved" | "closed";
export type TicketPriority = "low" | "normal" | "high" | "urgent";

export interface Ticket {
  id: string;
  ticket_no: number;
  user_id: string;
  kind: TicketKind;
  category: string;
  subject: string;
  body: string;
  priority: TicketPriority;
  status: TicketStatus;
  rating: number | null;
  rating_note: string | null;
  assigned_to: string | null;
  customer_email: string | null;
  customer_name: string | null;
  last_reply_at: string | null;
  last_reply_by_admin: boolean;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  author_id: string;
  from_admin: boolean;
  internal: boolean;
  body: string;
  created_at: string;
}

export const CATEGORIES: [string, string][] = [
  ["app", "App problem or error"],
  ["data_import", "Data import / sync"],
  ["brokers", "Broker connection"],
  ["tax", "Tax and ITR"],
  ["portfolio", "Portfolio and prices"],
  ["account", "Login and account"],
  ["suggestion", "Suggestion / new feature"],
  ["other", "Other"],
];
export const categoryLabel = (c: string) =>
  CATEGORIES.find(([k]) => k === c)?.[1] ?? c;

export const STATUS_LABEL: Record<TicketStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  resolved: "Resolved",
  closed: "Closed",
};
export const STATUS_CLS: Record<TicketStatus, string> = {
  open: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  in_progress: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
  resolved: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300",
  closed: "bg-black/10 opacity-70 dark:bg-white/10",
};
export const PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** The support tables arrive with migration 0018; until then show a friendly message. */
export function friendly(message: string) {
  return /does not exist|schema cache/i.test(message)
    ? "Help & feedback is being set up. Please try again in a few minutes."
    : message;
}

/** Asks the database a yes/no question about the signed-in user (cached for this tab). */
function useUserFlag(fn: "is_admin" | "can_use_tax_records", cacheKey: string): boolean | null {
  const [flag, setFlag] = useState<boolean | null>(null);
  useEffect(() => {
    const cached = sessionStorage.getItem(cacheKey);
    if (cached !== null) {
      setFlag(cached === "1"); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    db()
      .rpc(fn)
      .then(({ data, error }) => {
        const yes = !error && data === true;
        sessionStorage.setItem(cacheKey, yes ? "1" : "0");
        setFlag(yes);
      });
  }, [fn, cacheKey]);
  return flag;
}

/** Whether the signed-in user is an admin. */
export const useIsAdmin = () => useUserFlag("is_admin", "kuberflow.isAdmin");

/** Whether the signed-in user may use Tax records (see migration 0021). */
export const useCanUseRecords = () => useUserFlag("can_use_tax_records", "kuberflow.taxRecords");

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_CLS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Thread({
  messages,
  ticket,
  showInternal,
}: {
  messages: TicketMessage[];
  ticket: Ticket;
  showInternal?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-lg bg-black/5 p-3 text-sm whitespace-pre-wrap dark:bg-white/10">
        <div className="mb-1 text-xs opacity-60">
          {ticket.customer_name || ticket.customer_email || "Customer"} ·{" "}
          {when(ticket.created_at)}
        </div>
        {ticket.body}
      </div>
      {messages
        .filter((m) => showInternal || !m.internal)
        .map((m) => (
          <div
            key={m.id}
            className={`rounded-lg p-3 text-sm whitespace-pre-wrap ${
              m.internal
                ? "border border-dashed border-amber-500/60 bg-amber-500/10"
                : m.from_admin
                  ? "ml-6 bg-emerald-700/10"
                  : "mr-6 bg-black/5 dark:bg-white/10"
            }`}
          >
            <div className="mb-1 text-xs opacity-60">
              {m.internal
                ? "Internal note"
                : m.from_admin
                  ? "KuberFloww support"
                  : "Customer"}{" "}
              · {when(m.created_at)}
            </div>
            {m.body}
          </div>
        ))}
    </div>
  );
}
