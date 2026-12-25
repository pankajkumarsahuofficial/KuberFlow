"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Card,
  ErrorNote,
  Field,
  btnCls,
  ghostBtnCls,
  inputCls,
} from "@/components/ui";
import { db } from "@/lib/db";
import {
  CATEGORIES,
  StatusBadge,
  Thread,
  categoryLabel,
  friendly,
  when,
  type Ticket,
  type TicketKind,
  type TicketMessage,
} from "@/lib/support";

export default function SupportPage() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [open, setOpen] = useState<Ticket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    kind: "complaint" as TicketKind,
    category: "app",
    subject: "",
    body: "",
    priority: "normal",
  });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db()
      .from("support_tickets")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) setError(friendly(error.message));
    else setTickets((data ?? []) as Ticket[]);
  }, []);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await db()
      .from("support_tickets")
      .insert({
        kind: form.kind,
        category: form.category,
        subject: form.subject.trim(),
        body: form.body.trim(),
        priority: form.priority,
      })
      .select("ticket_no")
      .single();
    setBusy(false);
    if (error) return setError(friendly(error.message));
    setSent(data.ticket_no as number);
    setForm({ ...form, subject: "", body: "" });
    void load();
  }

  if (open)
    return (
      <TicketView ticket={open} onBack={() => (setOpen(null), void load())} />
    );

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Help &amp; feedback</h1>
      <p className="text-sm opacity-70">
        Tell us about a problem or share an idea. Only you and the KuberFloww
        support team can see what you write here.
      </p>
      <ErrorNote error={error} />
      <Card title="Raise a complaint or give feedback">
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="flex gap-2 sm:col-span-2">
            {(["complaint", "feedback"] as TicketKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    kind: k,
                    category: k === "feedback" ? "suggestion" : "app",
                  })
                }
                className={`${ghostBtnCls} ${form.kind === k ? "border-emerald-700 bg-emerald-700/10" : ""}`}
              >
                {k === "complaint"
                  ? "Complaint / problem"
                  : "Feedback / suggestion"}
              </button>
            ))}
          </div>
          <Field label="Topic">
            <select
              className={inputCls}
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              {CATEGORIES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          {form.kind === "complaint" && (
            <Field label="How urgent?">
              <select
                className={inputCls}
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High: I cannot use the app</option>
              </select>
            </Field>
          )}
          <div className="sm:col-span-2">
            <Field label="Subject">
              <input
                className={inputCls}
                required
                minLength={3}
                maxLength={150}
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Details">
              <textarea
                className={`${inputCls} min-h-28`}
                required
                maxLength={5000}
                placeholder={
                  form.kind === "complaint"
                    ? "What happened, on which page, and what you expected"
                    : "Your idea or feedback"
                }
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
              />
            </Field>
          </div>
          <div className="flex items-center gap-3 sm:col-span-2">
            <button className={btnCls} disabled={busy}>
              {busy ? "Sending..." : "Send"}
            </button>
            {sent && (
              <span className="text-sm text-emerald-700">
                Received. Your ticket number is #{sent}.
              </span>
            )}
          </div>
        </form>
      </Card>
      <Card title="My tickets">
        {!tickets ? (
          <p className="text-sm opacity-60">Loading...</p>
        ) : tickets.length === 0 ? (
          <p className="text-sm opacity-60">Nothing yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-black/5 dark:divide-white/10">
            {tickets.map((t) => (
              <li key={t.id}>
                <button
                  className="flex w-full flex-wrap items-center gap-2 py-2 text-left text-sm"
                  onClick={() => setOpen(t)}
                >
                  <span className="opacity-60">#{t.ticket_no}</span>
                  <span className="flex-1 font-medium">{t.subject}</span>
                  {t.last_reply_by_admin && t.status !== "closed" && (
                    <span className="text-xs text-emerald-700">New reply</span>
                  )}
                  <StatusBadge status={t.status} />
                  <span className="w-full text-xs opacity-60">
                    {t.kind === "complaint" ? "Complaint" : "Feedback"} ·{" "}
                    {categoryLabel(t.category)} · {when(t.created_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function TicketView({
  ticket: initial,
  onBack,
}: {
  ticket: Ticket;
  onBack: () => void;
}) {
  const [ticket, setTicket] = useState(initial);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [reply, setReply] = useState("");
  const [rating, setRating] = useState(initial.rating ?? 0);
  const [note, setNote] = useState(initial.rating_note ?? "");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [t, m] = await Promise.all([
      db().from("support_tickets").select("*").eq("id", initial.id).single(),
      db()
        .from("support_messages")
        .select("*")
        .eq("ticket_id", initial.id)
        .order("created_at"),
    ]);
    if (t.error || m.error)
      return setError(friendly((t.error ?? m.error)!.message));
    setTicket(t.data as Ticket);
    setMessages((m.data ?? []) as TicketMessage[]);
  }, [initial.id]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [load]);

  async function send() {
    if (!reply.trim()) return;
    const { error } = await db()
      .from("support_messages")
      .insert({ ticket_id: ticket.id, body: reply.trim() });
    if (error) return setError(friendly(error.message));
    setReply("");
    void load();
  }

  async function update(patch: Partial<Ticket>) {
    const { error } = await db()
      .from("support_tickets")
      .update(patch)
      .eq("id", ticket.id);
    if (error) return setError(friendly(error.message));
    void load();
  }

  const done = ticket.status === "resolved" || ticket.status === "closed";
  return (
    <div className="flex flex-col gap-4">
      <button className={`${ghostBtnCls} self-start`} onClick={onBack}>
        ← My tickets
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">
          #{ticket.ticket_no} {ticket.subject}
        </h1>
        <StatusBadge status={ticket.status} />
      </div>
      <ErrorNote error={error} />
      <Thread messages={messages} ticket={ticket} />
      {ticket.status !== "closed" && (
        <Card>
          <textarea
            className={`${inputCls} min-h-20`}
            placeholder="Write a reply"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={btnCls} onClick={send} disabled={!reply.trim()}>
              Send reply
            </button>
            <button
              className={ghostBtnCls}
              onClick={() => update({ status: "closed" })}
            >
              Close ticket
            </button>
          </div>
        </Card>
      )}
      {done && (
        <Card title="How was our help?">
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                aria-label={`${n} stars`}
                className={`text-2xl ${n <= rating ? "text-amber-500" : "opacity-30"}`}
                onClick={() => setRating(n)}
              >
                ★
              </button>
            ))}
          </div>
          <input
            className={`${inputCls} mt-2`}
            placeholder="Anything to add? (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className={btnCls}
              disabled={!rating}
              onClick={() =>
                update({ rating, rating_note: note.trim() || null })
              }
            >
              {ticket.rating ? "Update rating" : "Submit rating"}
            </button>
            <button
              className={ghostBtnCls}
              onClick={() => update({ status: "open" })}
            >
              Problem not solved? Reopen
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}
