"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Card,
  ErrorNote,
  btnCls,
  ghostBtnCls,
  inputCls,
} from "@/components/ui";
import { db } from "@/lib/db";
import {
  CATEGORIES,
  PRIORITY_LABEL,
  STATUS_LABEL,
  StatusBadge,
  Thread,
  categoryLabel,
  friendly,
  when,
  type Ticket,
  type TicketMessage,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/support";

/** Admin inbox for complaints and feedback. */
export function TicketsTab({
  tickets,
  reload,
}: {
  tickets: Ticket[];
  reload: () => void;
}) {
  const [f, setF] = useState({
    status: "active",
    kind: "",
    category: "",
    priority: "",
    q: "",
  });
  const [open, setOpen] = useState<string | null>(null);

  const list = useMemo(
    () =>
      tickets.filter(
        (t) =>
          (f.status === "" ||
            (f.status === "active"
              ? t.status === "open" || t.status === "in_progress"
              : t.status === f.status)) &&
          (!f.kind || t.kind === f.kind) &&
          (!f.category || t.category === f.category) &&
          (!f.priority || t.priority === f.priority) &&
          (!f.q ||
            `${t.ticket_no} ${t.subject} ${t.body} ${t.customer_email ?? ""} ${t.customer_name ?? ""}`
              .toLowerCase()
              .includes(f.q.toLowerCase())),
      ),
    [tickets, f],
  );

  const current = tickets.find((t) => t.id === open);
  if (current)
    return (
      <TicketDetail
        ticket={current}
        onBack={() => setOpen(null)}
        reload={reload}
      />
    );

  const sel = (key: keyof typeof f, opts: [string, string][], all: string) => (
    <select
      className={`${inputCls} !w-auto`}
      value={f[key]}
      onChange={(e) => setF({ ...f, [key]: e.target.value })}
    >
      <option value="">{all}</option>
      {opts.map(([k, l]) => (
        <option key={k} value={k}>
          {l}
        </option>
      ))}
    </select>
  );

  return (
    <Card title={`Tickets (${list.length})`}>
      <div className="mb-3 flex flex-wrap gap-2">
        {sel(
          "status",
          [
            ["active", "Open + in progress"],
            ...(Object.entries(STATUS_LABEL) as [string, string][]),
          ],
          "All statuses",
        )}
        {sel(
          "kind",
          [
            ["complaint", "Complaints"],
            ["feedback", "Feedback"],
          ],
          "Complaints + feedback",
        )}
        {sel("category", CATEGORIES, "All topics")}
        {sel(
          "priority",
          Object.entries(PRIORITY_LABEL) as [string, string][],
          "Any priority",
        )}
        <input
          className={`${inputCls} !w-48`}
          placeholder="Search"
          value={f.q}
          onChange={(e) => setF({ ...f, q: e.target.value })}
        />
      </div>
      {list.length === 0 ? (
        <p className="text-sm opacity-60">No tickets here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs opacity-60">
              <tr>
                <th className="py-1 pr-2">#</th>
                <th className="pr-2">Subject</th>
                <th className="pr-2">Customer</th>
                <th className="pr-2">Type</th>
                <th className="pr-2">Priority</th>
                <th className="pr-2">Status</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr
                  key={t.id}
                  className="cursor-pointer border-t border-black/5 hover:bg-black/5 dark:border-white/10 dark:hover:bg-white/5"
                  onClick={() => setOpen(t.id)}
                >
                  <td className="py-2 pr-2 opacity-60">{t.ticket_no}</td>
                  <td className="pr-2 font-medium">
                    {t.subject}
                    {!t.last_reply_by_admin && t.status !== "closed" && (
                      <span className="ml-2 text-xs text-amber-700">
                        awaiting reply
                      </span>
                    )}
                  </td>
                  <td className="pr-2">
                    {t.customer_name || t.customer_email}
                  </td>
                  <td className="pr-2">
                    {t.kind === "complaint" ? "Complaint" : "Feedback"} ·{" "}
                    {categoryLabel(t.category)}
                  </td>
                  <td
                    className={`pr-2 ${t.priority === "urgent" || t.priority === "high" ? "text-red-700 dark:text-red-400" : ""}`}
                  >
                    {PRIORITY_LABEL[t.priority]}
                  </td>
                  <td className="pr-2">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="whitespace-nowrap opacity-70">
                    {when(t.updated_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function TicketDetail({
  ticket,
  onBack,
  reload,
}: {
  ticket: Ticket;
  onBack: () => void;
  reload: () => void;
}) {
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db()
      .from("support_messages")
      .select("*")
      .eq("ticket_id", ticket.id)
      .order("created_at");
    if (error) return setError(friendly(error.message));
    setMessages((data ?? []) as TicketMessage[]);
  }, [ticket.id]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
    void db()
      .from("profiles")
      .select("phone")
      .eq("id", ticket.user_id)
      .maybeSingle()
      .then(({ data }) => setPhone((data?.phone as string | null) ?? null));
  }, [load, ticket.user_id]);

  async function send(resolve = false) {
    if (reply.trim()) {
      const { error } = await db()
        .from("support_messages")
        .insert({ ticket_id: ticket.id, body: reply.trim(), internal });
      if (error) return setError(friendly(error.message));
    }
    if (resolve) await set({ status: "resolved" });
    setReply("");
    setInternal(false);
    void load();
    reload();
  }

  async function set(patch: Partial<Ticket>) {
    const { error } = await db()
      .from("support_tickets")
      .update(patch)
      .eq("id", ticket.id);
    if (error) setError(friendly(error.message));
    reload();
  }

  async function assignToMe() {
    const { data } = await db().auth.getUser();
    if (data.user) await set({ assigned_to: data.user.id });
  }

  return (
    <div className="flex flex-col gap-3">
      <button className={`${ghostBtnCls} self-start`} onClick={onBack}>
        ← All tickets
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">
          #{ticket.ticket_no} {ticket.subject}
        </h2>
        <StatusBadge status={ticket.status} />
      </div>
      <ErrorNote error={error} />
      <div className="grid gap-3 md:grid-cols-[1fr_16rem]">
        <div className="flex flex-col gap-3">
          <Thread messages={messages} ticket={ticket} showInternal />
          <Card>
            <textarea
              className={`${inputCls} min-h-24`}
              placeholder={
                internal
                  ? "Internal note (customer will not see this)"
                  : "Reply to the customer"
              }
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={internal}
                onChange={(e) => setInternal(e.target.checked)}
              />{" "}
              Internal note
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                className={btnCls}
                disabled={!reply.trim()}
                onClick={() => send(false)}
              >
                {internal ? "Save note" : "Send reply"}
              </button>
              {!internal && (
                <button className={ghostBtnCls} onClick={() => send(true)}>
                  {reply.trim() ? "Send and mark resolved" : "Mark resolved"}
                </button>
              )}
            </div>
          </Card>
        </div>
        <Card title="Details">
          <div className="flex flex-col gap-2 text-sm">
            <div>
              <div className="text-xs opacity-60">Customer</div>
              {ticket.customer_name || "-"}
              <div className="opacity-80">{ticket.customer_email}</div>
              {phone && <div className="opacity-80">{phone}</div>}
              <div className="mt-1 flex gap-2">
                {ticket.customer_email && (
                  <a
                    className="underline"
                    href={`mailto:${ticket.customer_email}?subject=${encodeURIComponent(`Ticket #${ticket.ticket_no}: ${ticket.subject}`)}`}
                  >
                    Email
                  </a>
                )}
                {phone && (
                  <a
                    className="underline"
                    target="_blank"
                    rel="noreferrer"
                    href={`https://wa.me/${phone.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`}
                  >
                    WhatsApp
                  </a>
                )}
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs opacity-60">Status</span>
              <select
                className={inputCls}
                value={ticket.status}
                onChange={(e) =>
                  set({ status: e.target.value as TicketStatus })
                }
              >
                {(Object.entries(STATUS_LABEL) as [TicketStatus, string][]).map(
                  ([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs opacity-60">Priority</span>
              <select
                className={inputCls}
                value={ticket.priority}
                onChange={(e) =>
                  set({ priority: e.target.value as TicketPriority })
                }
              >
                {(
                  Object.entries(PRIORITY_LABEL) as [TicketPriority, string][]
                ).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs opacity-60">Topic</span>
              <select
                className={inputCls}
                value={ticket.category}
                onChange={(e) => set({ category: e.target.value })}
              >
                {CATEGORIES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <div className="text-xs opacity-60">Assigned</div>
              {ticket.assigned_to ? "Assigned" : "Nobody"}{" "}
              <button className="ml-1 underline" onClick={assignToMe}>
                Assign to me
              </button>
            </div>
            <div className="text-xs opacity-60">
              Raised {when(ticket.created_at)}
            </div>
            {ticket.resolved_at && (
              <div className="text-xs opacity-60">
                Resolved {when(ticket.resolved_at)}
              </div>
            )}
            {ticket.rating && (
              <div>
                <div className="text-xs opacity-60">Customer rating</div>
                <span className="text-amber-500">
                  {"★".repeat(ticket.rating)}
                </span>
                <span className="opacity-30">
                  {"★".repeat(5 - ticket.rating)}
                </span>
                {ticket.rating_note && (
                  <div className="opacity-80">{ticket.rating_note}</div>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
