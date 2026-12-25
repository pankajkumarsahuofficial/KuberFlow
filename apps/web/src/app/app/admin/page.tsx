"use client";

import { useCallback, useEffect, useState } from "react";
import { ContactsTab } from "@/components/crm/contacts";
import { TicketsTab } from "@/components/crm/tickets";
import { Bar, Card, ErrorNote, ghostBtnCls } from "@/components/ui";
import {
  STAGES,
  inr,
  type Contact,
  type Followup,
  type Invoice,
} from "@/lib/crm";
import { db } from "@/lib/db";
import {
  CATEGORIES,
  categoryLabel,
  friendly,
  useIsAdmin,
  when,
  type Ticket,
} from "@/lib/support";

const TABS = [
  "Overview",
  "Tickets",
  "Contacts",
  "Follow-ups",
  "Billing",
  "Reports",
] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const admin = useIsAdmin();
  const [tab, setTab] = useState<Tab>("Overview");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openContact, setOpenContact] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const [t, c, f, i] = await Promise.all([
      db()
        .from("support_tickets")
        .select("*")
        .order("updated_at", { ascending: false }),
      db()
        .from("crm_contacts")
        .select("*")
        .order("updated_at", { ascending: false }),
      db().from("crm_followups").select("*").order("due_at"),
      db()
        .from("crm_invoices")
        .select("*")
        .order("issue_date", { ascending: false }),
    ]);
    const err = t.error ?? c.error ?? f.error ?? i.error;
    if (err) return setError(friendly(err.message));
    setTickets((t.data ?? []) as Ticket[]);
    setContacts((c.data ?? []) as Contact[]);
    setFollowups((f.data ?? []) as Followup[]);
    setInvoices((i.data ?? []) as Invoice[]);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (admin) void load(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [admin, load]);

  if (admin === null) return <p className="text-sm opacity-60">Loading...</p>;
  if (!admin)
    return (
      <Card title="Admins only">
        <p className="text-sm">This area is for the KuberFloww support team.</p>
      </Card>
    );

  const name = (id: string) =>
    contacts.find((c) => c.id === id)?.name ?? "Contact";
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const due = followups.filter(
    (f) => !f.done && new Date(f.due_at) <= endOfToday,
  );
  const pending = invoices.filter(
    (i) => i.status === "sent" || i.status === "draft",
  );
  const active = tickets.filter(
    (t) => t.status === "open" || t.status === "in_progress",
  );
  const goTo = (id: string) => {
    setOpenContact(id);
    setTab("Contacts");
  };

  async function toggle(f: Followup) {
    await db()
      .from("crm_followups")
      .update({
        done: !f.done,
        done_at: f.done ? null : new Date().toISOString(),
      })
      .eq("id", f.id);
    void load();
  }

  const followupList = (list: Followup[]) => (
    <ul className="flex flex-col gap-1 text-sm">
      {list.map((f) => (
        <li key={f.id} className="flex items-center gap-2">
          <input type="checkbox" checked={f.done} onChange={() => toggle(f)} />
          <span
            className={`flex-1 ${f.done ? "line-through opacity-50" : new Date(f.due_at).getTime() < now ? "text-red-700 dark:text-red-400" : ""}`}
          >
            {f.title} ·{" "}
            <button className="underline" onClick={() => goTo(f.contact_id)}>
              {name(f.contact_id)}
            </button>{" "}
            · {when(f.due_at)}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Admin CRM</h1>
        <button className={ghostBtnCls} onClick={() => void load()}>
          Refresh
        </button>
      </div>
      <div className="flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => {
              setTab(t);
              if (t === "Contacts") setOpenContact(null);
            }}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-sm ${tab === t ? "bg-emerald-700/15 font-medium text-emerald-800 dark:text-emerald-300" : "opacity-80 hover:bg-black/5 dark:hover:bg-white/10"}`}
          >
            {t}
            {t === "Tickets" && active.length > 0 && ` (${active.length})`}
            {t === "Follow-ups" && due.length > 0 && ` (${due.length})`}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />

      {tab === "Overview" && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Open tickets"
              value={String(active.length)}
              onClick={() => setTab("Tickets")}
            />
            <Stat
              label="Follow-ups due today"
              value={String(due.length)}
              onClick={() => setTab("Follow-ups")}
            />
            <Stat
              label="Pending payments"
              value={inr(pending.reduce((n, i) => n + i.amount_paise / 100, 0))}
              onClick={() => setTab("Billing")}
            />
            <Stat
              label="Contacts"
              value={String(contacts.length)}
              onClick={() => setTab("Contacts")}
            />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card title="Today's follow-ups">
              {due.length ? (
                followupList(due)
              ) : (
                <p className="text-sm opacity-60">Nothing due.</p>
              )}
            </Card>
            <Card title="Tickets waiting for a reply">
              {active.filter((t) => !t.last_reply_by_admin).length === 0 ? (
                <p className="text-sm opacity-60">All answered.</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {active
                    .filter((t) => !t.last_reply_by_admin)
                    .slice(0, 8)
                    .map((t) => (
                      <li key={t.id}>
                        <button
                          className="text-left hover:underline"
                          onClick={() => setTab("Tickets")}
                        >
                          #{t.ticket_no} {t.subject}{" "}
                          <span className="opacity-60">
                            · {t.customer_name || t.customer_email}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </Card>
            <Card title="Pending payments">
              {pending.length === 0 ? (
                <p className="text-sm opacity-60">None.</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {pending.map((i) => (
                    <li key={i.id} className="flex gap-2">
                      <span className="opacity-60">#{i.invoice_no}</span>
                      <button
                        className="flex-1 text-left hover:underline"
                        onClick={() => goTo(i.contact_id)}
                      >
                        {name(i.contact_id)}
                      </button>
                      <span>{inr(i.amount_paise / 100)}</span>
                      {i.due_date && (
                        <span
                          className={
                            i.due_date <
                            new Date(now).toISOString().slice(0, 10)
                              ? "text-red-700"
                              : "opacity-60"
                          }
                        >
                          due {i.due_date}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Pipeline">
              {STAGES.map(([s, l]) => {
                const n = contacts.filter((c) => c.stage === s).length;
                return (
                  <div key={s} className="mb-2 text-sm">
                    <div className="flex justify-between">
                      <span>{l}</span>
                      <span>{n}</span>
                    </div>
                    <Bar value={n} max={Math.max(1, contacts.length)} />
                  </div>
                );
              })}
            </Card>
          </div>
        </>
      )}
      {tab === "Tickets" && (
        <TicketsTab tickets={tickets} reload={() => void load()} />
      )}
      {tab === "Contacts" && (
        <ContactsTab
          contacts={contacts}
          reload={() => void load()}
          openId={openContact}
          setOpenId={setOpenContact}
        />
      )}
      {tab === "Follow-ups" && (
        <>
          <Card title="Due and overdue">
            {due.length ? (
              followupList(due)
            ) : (
              <p className="text-sm opacity-60">Nothing due.</p>
            )}
          </Card>
          <Card title="Upcoming">
            {followupList(
              followups.filter(
                (f) => !f.done && new Date(f.due_at) > endOfToday,
              ),
            )}
          </Card>
          <Card title="Done (latest 20)">
            {followupList(
              followups
                .filter((f) => f.done)
                .slice(-20)
                .reverse(),
            )}
          </Card>
          <p className="text-sm opacity-60">
            Add follow-ups from a contact&apos;s page. Each one has a Google
            Calendar link for a phone reminder.
          </p>
        </>
      )}
      {tab === "Billing" && (
        <Card title="Invoices">
          <div className="mb-3 grid grid-cols-3 gap-3 text-sm">
            <Stat
              label="Paid"
              value={inr(
                invoices
                  .filter((i) => i.status === "paid")
                  .reduce((n, i) => n + i.amount_paise / 100, 0),
              )}
            />
            <Stat
              label="Pending"
              value={inr(pending.reduce((n, i) => n + i.amount_paise / 100, 0))}
            />
            <Stat label="Invoices" value={String(invoices.length)} />
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs opacity-60">
              <tr>
                <th className="py-1">#</th>
                <th>Client</th>
                <th>Date</th>
                <th className="text-right">Amount</th>
                <th className="pl-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr
                  key={i.id}
                  className="border-t border-black/5 dark:border-white/10"
                >
                  <td className="py-1.5 opacity-60">{i.invoice_no}</td>
                  <td>
                    <button
                      className="hover:underline"
                      onClick={() => goTo(i.contact_id)}
                    >
                      {name(i.contact_id)}
                    </button>
                  </td>
                  <td>{i.issue_date}</td>
                  <td className="text-right tabular-nums">
                    {inr(i.amount_paise / 100)}
                  </td>
                  <td className="pl-2">{i.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-sm opacity-60">
            Create invoices, mark them paid and download the PDF from a
            contact&apos;s page.
          </p>
        </Card>
      )}
      {tab === "Reports" && (
        <Reports
          tickets={tickets}
          contacts={contacts}
          invoices={invoices}
          now={now}
        />
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  onClick,
}: {
  label: string;
  value: string;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl border border-black/10 p-3 text-left dark:border-white/15"
      disabled={!onClick}
    >
      <div className="text-xs opacity-60">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </button>
  );
}

function Reports({
  tickets,
  contacts,
  invoices,
  now,
}: {
  tickets: Ticket[];
  contacts: Contact[];
  invoices: Invoice[];
  now: number;
}) {
  const rated = tickets.filter((t) => t.rating);
  const avgRating = rated.length
    ? rated.reduce((n, t) => n + (t.rating ?? 0), 0) / rated.length
    : 0;
  const solved = tickets.filter((t) => t.resolved_at);
  const avgHours = solved.length
    ? solved.reduce(
        (n, t) =>
          n +
          (new Date(t.resolved_at!).getTime() -
            new Date(t.created_at).getTime()) /
            3_600_000,
        0,
      ) / solved.length
    : 0;
  const leads = contacts.filter((c) => !c.user_id);
  const won = contacts.filter((c) => c.stage === "won").length;
  const lost = contacts.filter((c) => c.stage === "lost").length;
  const months: string[] = [];
  for (let k = 5; k >= 0; k--) {
    const d = new Date(now);
    d.setDate(1);
    d.setMonth(d.getMonth() - k);
    months.push(d.toISOString().slice(0, 7));
  }
  const paidBy = (m: string) =>
    invoices
      .filter(
        (i) => i.status === "paid" && (i.paid_on ?? i.issue_date).startsWith(m),
      )
      .reduce((n, i) => n + i.amount_paise / 100, 0);
  const maxPaid = Math.max(1, ...months.map(paidBy));
  const byCat = CATEGORIES.map(
    ([k]) => [k, tickets.filter((t) => t.category === k).length] as const,
  ).filter(([, n]) => n > 0);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card title="Complaints and feedback">
        <div className="grid grid-cols-2 gap-3">
          <Stat
            label="Complaints"
            value={String(tickets.filter((t) => t.kind === "complaint").length)}
          />
          <Stat
            label="Feedback"
            value={String(tickets.filter((t) => t.kind === "feedback").length)}
          />
          <Stat
            label="Average rating"
            value={
              rated.length
                ? `${avgRating.toFixed(1)} / 5 (${rated.length})`
                : "-"
            }
          />
          <Stat
            label="Average time to resolve"
            value={
              solved.length
                ? avgHours < 48
                  ? `${avgHours.toFixed(1)} hours`
                  : `${(avgHours / 24).toFixed(1)} days`
                : "-"
            }
          />
        </div>
      </Card>
      <Card title="Tickets by topic">
        {byCat.length === 0 ? (
          <p className="text-sm opacity-60">No tickets yet.</p>
        ) : (
          byCat.map(([k, n]) => (
            <div key={k} className="mb-2 text-sm">
              <div className="flex justify-between">
                <span>{categoryLabel(k)}</span>
                <span>{n}</span>
              </div>
              <Bar value={n} max={tickets.length} />
            </div>
          ))
        )}
      </Card>
      <Card title="Leads and conversions">
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Leads (not app users)" value={String(leads.length)} />
          <Stat label="Won" value={String(won)} />
          <Stat
            label="Conversion"
            value={
              won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : "-"
            }
          />
        </div>
      </Card>
      <Card title="Income by month (paid invoices)">
        {months.map((m) => (
          <div key={m} className="mb-2 text-sm">
            <div className="flex justify-between">
              <span>
                {new Date(`${m}-01`).toLocaleDateString("en-IN", {
                  month: "short",
                  year: "numeric",
                })}
              </span>
              <span className="tabular-nums">{inr(paidBy(m))}</span>
            </div>
            <Bar value={paidBy(m)} max={maxPaid} />
          </div>
        ))}
      </Card>
    </div>
  );
}
