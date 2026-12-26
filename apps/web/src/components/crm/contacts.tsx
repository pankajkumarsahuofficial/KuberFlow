"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  ACTIVITY_LABEL,
  STAGES,
  calendarLink,
  inr,
  invoiceTotals,
  printInvoice,
  stageLabel,
  waLink,
  type Activity,
  type Contact,
  type Followup,
  type Invoice,
  type InvoiceItem,
  type Stage,
} from "@/lib/crm";
import { StatusBadge, friendly, when, type Ticket } from "@/lib/support";

const EMPTY = {
  name: "",
  phone: "",
  email: "",
  pan: "",
  city: "",
  tags: "lead",
  source: "",
  notes: "",
};

/** Contacts list and pipeline board. */
export function ContactsTab({
  contacts,
  reload,
  openId,
  setOpenId,
}: {
  contacts: Contact[];
  reload: () => void;
  openId: string | null;
  setOpenId: (id: string | null) => void;
}) {
  const [view, setView] = useState<"list" | "board">("board");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);

  const tags = useMemo(
    () => [...new Set(contacts.flatMap((c) => c.tags))].sort(),
    [contacts],
  );
  const list = contacts.filter(
    (c) =>
      (!tag || c.tags.includes(tag)) &&
      (!q ||
        `${c.name} ${c.phone ?? ""} ${c.email ?? ""} ${c.pan ?? ""} ${c.city ?? ""}`
          .toLowerCase()
          .includes(q.toLowerCase())),
  );

  const current = contacts.find((c) => c.id === openId);
  if (current)
    return (
      <ContactProfile
        contact={current}
        onBack={() => setOpenId(null)}
        reload={reload}
      />
    );

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await db()
      .from("crm_contacts")
      .insert({
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        pan: form.pan.trim().toUpperCase() || null,
        city: form.city.trim() || null,
        tags: form.tags
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
        source: form.source.trim() || null,
        notes: form.notes.trim() || null,
      });
    if (error) return setError(friendly(error.message));
    setForm(EMPTY);
    setAdding(false);
    reload();
  }

  async function sync() {
    const { data, error } = await db().rpc("crm_sync_customers");
    if (error) return setError(friendly(error.message));
    setMsg(`${data ?? 0} app users added as contacts.`);
    reload();
  }

  async function move(id: string, stage: Stage) {
    const c = contacts.find((x) => x.id === id);
    if (!c || c.stage === stage) return;
    const { error } = await db()
      .from("crm_contacts")
      .update({ stage, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return setError(friendly(error.message));
    await db()
      .from("crm_activities")
      .insert({
        contact_id: id,
        kind: "stage",
        body: `${stageLabel(c.stage)} → ${stageLabel(stage)}`,
      });
    reload();
  }

  return (
    <div className="flex flex-col gap-3">
      <ErrorNote error={error} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button className={btnCls} onClick={() => setAdding(!adding)}>
          + Add contact
        </button>
        <button className={ghostBtnCls} onClick={sync}>
          Add app users as contacts
        </button>
        <button
          className={ghostBtnCls}
          onClick={() => setView(view === "board" ? "list" : "board")}
        >
          {view === "board" ? "List view" : "Pipeline board"}
        </button>
        <input
          className={`${inputCls} !w-48`}
          placeholder="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className={`${inputCls} !w-auto`}
          value={tag}
          onChange={(e) => setTag(e.target.value)}
        >
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      {adding && (
        <Card title="New contact">
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
            <Field label="Name">
              <input
                className={inputCls}
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <input
                className={inputCls}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </Field>
            <Field label="Email">
              <input
                className={inputCls}
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </Field>
            <Field label="PAN">
              <input
                className={inputCls}
                value={form.pan}
                onChange={(e) => setForm({ ...form, pan: e.target.value })}
              />
            </Field>
            <Field label="City">
              <input
                className={inputCls}
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
              />
            </Field>
            <Field label="Tags (comma separated)">
              <input
                className={inputCls}
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
              />
            </Field>
            <Field label="Source">
              <input
                className={inputCls}
                placeholder="Referral, Instagram..."
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Notes">
                <input
                  className={inputCls}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </Field>
            </div>
            <button className={`${btnCls} sm:col-span-3 sm:w-fit`}>Save</button>
          </form>
        </Card>
      )}
      {view === "board" ? (
        <div className="grid gap-2 overflow-x-auto md:grid-cols-5">
          {STAGES.map(([s, label]) => {
            const col = list.filter((c) => c.stage === s);
            return (
              <div
                key={s}
                className="min-h-40 min-w-48 rounded-xl bg-black/5 p-2 dark:bg-white/5"
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => drag && void move(drag, s)}
              >
                <div className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide opacity-70">
                  {label} ({col.length})
                </div>
                <div className="flex flex-col gap-2">
                  {col.map((c) => (
                    <div
                      key={c.id}
                      draggable
                      onDragStart={() => setDrag(c.id)}
                      onDragEnd={() => setDrag(null)}
                      className="cursor-grab rounded-lg border border-black/10 bg-white p-2 text-sm dark:border-white/15 dark:bg-neutral-900"
                    >
                      <button
                        className="text-left font-medium hover:underline"
                        onClick={() => setOpenId(c.id)}
                      >
                        {c.name}
                      </button>
                      <div className="text-xs opacity-60">
                        {c.phone || c.email}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {c.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-black/5 px-1.5 text-xs dark:bg-white/10"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                      {/* Phones cannot drag: a small menu moves the card. */}
                      <select
                        className="mt-1 w-full rounded border border-black/10 bg-transparent text-xs md:hidden"
                        value={c.stage}
                        onChange={(e) => move(c.id, e.target.value as Stage)}
                      >
                        {STAGES.map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card title={`Contacts (${list.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs opacity-60">
                <tr>
                  <th className="py-1 pr-2">Name</th>
                  <th className="pr-2">Phone</th>
                  <th className="pr-2">Email</th>
                  <th className="pr-2">Stage</th>
                  <th>Tags</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr
                    key={c.id}
                    className="cursor-pointer border-t border-black/5 hover:bg-black/5 dark:border-white/10 dark:hover:bg-white/5"
                    onClick={() => setOpenId(c.id)}
                  >
                    <td className="py-2 pr-2 font-medium">{c.name}</td>
                    <td className="pr-2">{c.phone}</td>
                    <td className="pr-2">{c.email}</td>
                    <td className="pr-2">{stageLabel(c.stage)}</td>
                    <td>{c.tags.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

/** One contact: details, timeline, follow-ups, invoices, tickets and (if allowed) finance summary. */
function ContactProfile({
  contact: c,
  onBack,
  reload,
}: {
  contact: Contact;
  onBack: () => void;
  reload: () => void;
}) {
  const [acts, setActs] = useState<Activity[]>([]);
  const [fus, setFus] = useState<Followup[]>([]);
  const [invs, setInvs] = useState<Invoice[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [fin, setFin] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [act, setAct] = useState({
    kind: "call" as Activity["kind"],
    body: "",
  });
  const [fu, setFu] = useState({ title: "", due: "" });
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ ...c, tags: c.tags.join(", ") });
  const [inv, setInv] = useState<{
    items: InvoiceItem[];
    gst: number;
    due: string;
    note: string;
  } | null>(null);

  const load = useCallback(async () => {
    const [a, f, i, t] = await Promise.all([
      db()
        .from("crm_activities")
        .select("*")
        .eq("contact_id", c.id)
        .order("happened_at", { ascending: false }),
      db()
        .from("crm_followups")
        .select("*")
        .eq("contact_id", c.id)
        .order("due_at"),
      db()
        .from("crm_invoices")
        .select("*")
        .eq("contact_id", c.id)
        .order("issue_date", { ascending: false }),
      c.user_id
        ? db()
            .from("support_tickets")
            .select("*")
            .eq("user_id", c.user_id)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);
    const err = a.error ?? f.error ?? i.error ?? t.error;
    if (err) return setError(friendly(err.message));
    setActs((a.data ?? []) as Activity[]);
    setFus((f.data ?? []) as Followup[]);
    setInvs((i.data ?? []) as Invoice[]);
    setTickets((t.data ?? []) as Ticket[]);
    if (c.user_id) {
      const r = await db().rpc("crm_finance_summary", { p_user: c.user_id });
      setFin(r.error ? null : (r.data as Record<string, unknown>));
    }
  }, [c.id, c.user_id]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [load]);

  async function save() {
    const { error } = await db()
      .from("crm_contacts")
      .update({
        name: form.name,
        phone: form.phone || null,
        email: form.email || null,
        pan: form.pan?.toUpperCase() || null,
        city: form.city || null,
        source: form.source || null,
        notes: form.notes || null,
        tags: form.tags
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
        updated_at: new Date().toISOString(),
      })
      .eq("id", c.id);
    if (error) return setError(friendly(error.message));
    setEdit(false);
    reload();
  }

  async function remove() {
    if (invs.length)
      return setError(
        "This contact has invoices, so it cannot be deleted. Tag it 'inactive' instead.",
      );
    if (!window.confirm(`Delete ${c.name} and their notes and follow-ups?`))
      return;
    const { error } = await db().from("crm_contacts").delete().eq("id", c.id);
    if (error) return setError(friendly(error.message));
    reload();
    onBack();
  }

  async function addActivity() {
    if (!act.body.trim()) return;
    const { error } = await db()
      .from("crm_activities")
      .insert({ contact_id: c.id, kind: act.kind, body: act.body.trim() });
    if (error) return setError(friendly(error.message));
    setAct({ ...act, body: "" });
    void load();
  }

  async function addFollowup() {
    if (!fu.title.trim() || !fu.due) return;
    const { error } = await db()
      .from("crm_followups")
      .insert({
        contact_id: c.id,
        title: fu.title.trim(),
        due_at: new Date(fu.due).toISOString(),
      });
    if (error) return setError(friendly(error.message));
    setFu({ title: "", due: "" });
    void load();
  }

  async function toggle(f: Followup) {
    await db()
      .from("crm_followups")
      .update({
        done: !f.done,
        done_at: f.done ? null : new Date().toISOString(),
      })
      .eq("id", f.id);
    if (!f.done)
      await db()
        .from("crm_activities")
        .insert({
          contact_id: c.id,
          kind: "note",
          body: `Follow-up done: ${f.title}`,
        });
    void load();
  }

  async function saveInvoice() {
    if (!inv) return;
    const items = inv.items.filter((i) => i.desc.trim() && i.qty > 0);
    if (!items.length) return setError("Add at least one item.");
    const t = invoiceTotals(items, inv.gst);
    const { data, error } = await db()
      .from("crm_invoices")
      .insert({
        contact_id: c.id,
        items,
        gst_rate: inv.gst,
        amount_paise: Math.round(t.total * 100),
        due_date: inv.due || null,
        note: inv.note || null,
      })
      .select("invoice_no")
      .single();
    if (error) return setError(friendly(error.message));
    await db()
      .from("crm_activities")
      .insert({
        contact_id: c.id,
        kind: "invoice",
        body: `Invoice #${data.invoice_no} for ${inr(t.total)}`,
      });
    setInv(null);
    void load();
    reload();
  }

  async function setInvoice(i: Invoice, status: Invoice["status"]) {
    const { error } = await db()
      .from("crm_invoices")
      .update({
        status,
        paid_on:
          status === "paid" ? new Date().toISOString().slice(0, 10) : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", i.id);
    if (error) return setError(friendly(error.message));
    if (status === "paid")
      await db()
        .from("crm_activities")
        .insert({
          contact_id: c.id,
          kind: "invoice",
          body: `Invoice #${i.invoice_no} paid`,
        });
    void load();
    reload();
  }

  async function print(i: Invoice) {
    const { data } = await db().auth.getUser();
    printInvoice(i, c, { name: "KuberFloww", email: data.user?.email ?? "" });
  }

  return (
    <div className="flex flex-col gap-3">
      <button className={`${ghostBtnCls} self-start`} onClick={onBack}>
        ← Contacts
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">{c.name}</h2>
        <span className="rounded-full bg-black/5 px-2 py-0.5 text-xs dark:bg-white/10">
          {stageLabel(c.stage)}
        </span>
        {c.tags.map((t) => (
          <span key={t} className="rounded bg-emerald-700/10 px-1.5 text-xs">
            {t}
          </span>
        ))}
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2 text-sm">
        {c.phone && (
          <>
            <a className={ghostBtnCls} href={`tel:${c.phone}`}>
              Call
            </a>
            <a
              className={ghostBtnCls}
              target="_blank"
              rel="noreferrer"
              href={waLink(c.phone, `Hello ${c.name},`)}
            >
              WhatsApp
            </a>
          </>
        )}
        {c.email && (
          <a className={ghostBtnCls} href={`mailto:${c.email}`}>
            Email
          </a>
        )}
        <button className={ghostBtnCls} onClick={() => setEdit(!edit)}>
          Edit
        </button>
        <button className={`${ghostBtnCls} text-red-700`} onClick={remove}>
          Delete
        </button>
      </div>
      {edit && (
        <Card title="Edit contact">
          <div className="grid gap-3 sm:grid-cols-3">
            {(["name", "phone", "email", "pan", "city", "source"] as const).map(
              (k) => (
                <Field key={k} label={k[0]!.toUpperCase() + k.slice(1)}>
                  <input
                    className={inputCls}
                    value={form[k] ?? ""}
                    onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  />
                </Field>
              ),
            )}
            <Field label="Tags (comma separated)">
              <input
                className={inputCls}
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Notes">
                <input
                  className={inputCls}
                  value={form.notes ?? ""}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </Field>
            </div>
          </div>
          <button className={`${btnCls} mt-3`} onClick={save}>
            Save
          </button>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Details">
          <dl className="grid grid-cols-[7rem_1fr] gap-1 text-sm">
            <dt className="opacity-60">Phone</dt>
            <dd>{c.phone || "-"}</dd>
            <dt className="opacity-60">Email</dt>
            <dd>{c.email || "-"}</dd>
            <dt className="opacity-60">PAN</dt>
            <dd>{c.pan || "-"}</dd>
            <dt className="opacity-60">City</dt>
            <dd>{c.city || "-"}</dd>
            <dt className="opacity-60">Source</dt>
            <dd>{c.source || "-"}</dd>
            <dt className="opacity-60">App user</dt>
            <dd>{c.user_id ? "Yes" : "No"}</dd>
            <dt className="opacity-60">Notes</dt>
            <dd>{c.notes || "-"}</dd>
          </dl>
        </Card>

        <Card title="Finance file">
          {!c.user_id ? (
            <p className="text-sm opacity-60">Not an app user.</p>
          ) : !fin ? (
            <p className="text-sm opacity-60">Loading...</p>
          ) : !fin.shared ? (
            <p className="text-sm opacity-70">
              This customer has not allowed support to see their data (Settings
              &gt; Share with support).
            </p>
          ) : (
            <dl className="grid grid-cols-[10rem_1fr] gap-1 text-sm">
              <dt className="opacity-60">Trades imported</dt>
              <dd>{String(fin.trades)}</dd>
              <dt className="opacity-60">Holdings value</dt>
              <dd>{inr(Number(fin.holdings_value))}</dd>
              <dt className="opacity-60">Form 16 years</dt>
              <dd>{(fin.form16_years as string[]).join(", ") || "-"}</dd>
              <dt className="opacity-60">Tax paid this year</dt>
              <dd>{inr(Number(fin.tax_paid_this_year))}</dd>
              <dt className="opacity-60">Open tickets</dt>
              <dd>{String(fin.open_tickets)}</dd>
              <dt className="opacity-60">Last imports</dt>
              <dd>
                {(fin.last_imports as { source: string; at: string }[]).map(
                  (x) => (
                    <div key={x.source}>
                      {x.source}: {when(x.at)}
                    </div>
                  ),
                )}
              </dd>
            </dl>
          )}
        </Card>

        <Card title="Follow-ups">
          <div className="flex flex-wrap gap-2">
            <input
              className={`${inputCls} flex-1`}
              placeholder="What to do"
              value={fu.title}
              onChange={(e) => setFu({ ...fu, title: e.target.value })}
            />
            <input
              className={`${inputCls} !w-auto`}
              type="datetime-local"
              value={fu.due}
              onChange={(e) => setFu({ ...fu, due: e.target.value })}
            />
            <button className={btnCls} onClick={addFollowup}>
              Add
            </button>
          </div>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {fus.map((f) => (
              <li key={f.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={f.done}
                  onChange={() => toggle(f)}
                />
                <span
                  className={`flex-1 ${f.done ? "line-through opacity-50" : new Date(f.due_at) < new Date() ? "text-red-700 dark:text-red-400" : ""}`}
                >
                  {f.title} · {when(f.due_at)}
                </span>
                {!f.done && (
                  <a
                    className="text-xs underline"
                    target="_blank"
                    rel="noreferrer"
                    href={calendarLink(
                      `${f.title} (${c.name})`,
                      f.due_at,
                      c.phone ?? "",
                    )}
                  >
                    Google Calendar
                  </a>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Activity">
          <div className="flex flex-wrap gap-2">
            <select
              className={`${inputCls} !w-auto`}
              value={act.kind}
              onChange={(e) =>
                setAct({ ...act, kind: e.target.value as Activity["kind"] })
              }
            >
              {(
                [
                  "call",
                  "meeting",
                  "note",
                  "email",
                  "whatsapp",
                  "document",
                ] as const
              ).map((k) => (
                <option key={k} value={k}>
                  {ACTIVITY_LABEL[k]}
                </option>
              ))}
            </select>
            <input
              className={`${inputCls} flex-1`}
              placeholder="What happened"
              value={act.body}
              onChange={(e) => setAct({ ...act, body: e.target.value })}
            />
            <button className={btnCls} onClick={addActivity}>
              Log
            </button>
          </div>
          <ul className="mt-2 flex max-h-72 flex-col gap-1 overflow-y-auto text-sm">
            {acts.map((a) => (
              <li
                key={a.id}
                className="border-t border-black/5 py-1 dark:border-white/10"
              >
                <span className="text-xs opacity-60">
                  {ACTIVITY_LABEL[a.kind]} · {when(a.happened_at)}
                </span>
                <div>{a.body}</div>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          title="Invoices"
          right={
            !inv && (
              <button
                className={ghostBtnCls}
                onClick={() =>
                  setInv({
                    items: [{ desc: "", qty: 1, rate: 0 }],
                    gst: 0,
                    due: "",
                    note: "",
                  })
                }
              >
                + New invoice
              </button>
            )
          }
        >
          {inv && (
            <div className="mb-3 flex flex-col gap-2 rounded-lg bg-black/5 p-2 dark:bg-white/5">
              {inv.items.map((it, n) => (
                <div key={n} className="flex gap-2">
                  <input
                    className={`${inputCls} flex-1`}
                    placeholder="Item (e.g. ITR filing)"
                    value={it.desc}
                    onChange={(e) =>
                      setInv({
                        ...inv,
                        items: inv.items.map((x, j) =>
                          j === n ? { ...x, desc: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <input
                    className={`${inputCls} !w-16`}
                    type="number"
                    min={1}
                    value={it.qty}
                    onChange={(e) =>
                      setInv({
                        ...inv,
                        items: inv.items.map((x, j) =>
                          j === n ? { ...x, qty: Number(e.target.value) } : x,
                        ),
                      })
                    }
                  />
                  <input
                    className={`${inputCls} !w-28`}
                    type="number"
                    min={0}
                    placeholder="Rate"
                    value={it.rate || ""}
                    onChange={(e) =>
                      setInv({
                        ...inv,
                        items: inv.items.map((x, j) =>
                          j === n ? { ...x, rate: Number(e.target.value) } : x,
                        ),
                      })
                    }
                  />
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <button
                  className={ghostBtnCls}
                  onClick={() =>
                    setInv({
                      ...inv,
                      items: [...inv.items, { desc: "", qty: 1, rate: 0 }],
                    })
                  }
                >
                  + Item
                </button>
                GST %
                <input
                  className={`${inputCls} !w-20`}
                  type="number"
                  min={0}
                  value={inv.gst}
                  onChange={(e) =>
                    setInv({ ...inv, gst: Number(e.target.value) })
                  }
                />
                Due
                <input
                  className={`${inputCls} !w-auto`}
                  type="date"
                  value={inv.due}
                  onChange={(e) => setInv({ ...inv, due: e.target.value })}
                />
              </div>
              <input
                className={inputCls}
                placeholder="Note on the invoice (optional)"
                value={inv.note}
                onChange={(e) => setInv({ ...inv, note: e.target.value })}
              />
              <div className="flex items-center gap-2">
                <button className={btnCls} onClick={saveInvoice}>
                  Save invoice ({inr(invoiceTotals(inv.items, inv.gst).total)})
                </button>
                <button className={ghostBtnCls} onClick={() => setInv(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          <ul className="flex flex-col gap-1 text-sm">
            {invs.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center gap-2 border-t border-black/5 py-1 dark:border-white/10"
              >
                <span className="opacity-60">#{i.invoice_no}</span>
                <span className="flex-1">
                  {inr(i.amount_paise / 100)} · {i.issue_date}
                </span>
                <select
                  className="rounded border border-black/10 bg-transparent text-xs"
                  value={i.status}
                  onChange={(e) =>
                    setInvoice(i, e.target.value as Invoice["status"])
                  }
                >
                  {(["draft", "sent", "paid", "cancelled"] as const).map(
                    (s) => (
                      <option key={s}>{s}</option>
                    ),
                  )}
                </select>
                <button className="text-xs underline" onClick={() => print(i)}>
                  PDF
                </button>
                {c.phone && i.status !== "paid" && (
                  <a
                    className="text-xs underline"
                    target="_blank"
                    rel="noreferrer"
                    href={waLink(
                      c.phone,
                      `Hello ${c.name}, invoice #${i.invoice_no} for ${inr(i.amount_paise / 100)} is due. Thank you.`,
                    )}
                  >
                    Remind
                  </a>
                )}
              </li>
            ))}
          </ul>
        </Card>

        {c.user_id && (
          <Card title="Complaints and feedback">
            {tickets.length === 0 ? (
              <p className="text-sm opacity-60">None.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {tickets.map((t) => (
                  <li key={t.id} className="flex items-center gap-2">
                    <span className="opacity-60">#{t.ticket_no}</span>
                    <span className="flex-1">{t.subject}</span>
                    <StatusBadge status={t.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
