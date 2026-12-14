"use client";

export type Stage = "new" | "contacted" | "proposal" | "won" | "lost";

export interface Contact {
  id: string;
  user_id: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  pan: string | null;
  city: string | null;
  tags: string[];
  stage: Stage;
  source: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Followup {
  id: string;
  contact_id: string;
  title: string;
  due_at: string;
  done: boolean;
  done_at: string | null;
  created_at: string;
}

export interface Activity {
  id: string;
  contact_id: string;
  kind:
    | "call"
    | "meeting"
    | "note"
    | "email"
    | "whatsapp"
    | "document"
    | "stage"
    | "invoice";
  body: string;
  happened_at: string;
}

export interface InvoiceItem {
  desc: string;
  qty: number;
  rate: number;
}

export interface Invoice {
  id: string;
  invoice_no: number;
  contact_id: string;
  issue_date: string;
  due_date: string | null;
  items: InvoiceItem[];
  gst_rate: number;
  amount_paise: number;
  status: "draft" | "sent" | "paid" | "cancelled";
  paid_on: string | null;
  note: string | null;
  created_at: string;
}

export const STAGES: [Stage, string][] = [
  ["new", "New"],
  ["contacted", "Contacted"],
  ["proposal", "Proposal"],
  ["won", "Won"],
  ["lost", "Lost"],
];
export const stageLabel = (s: Stage) => STAGES.find(([k]) => k === s)?.[1] ?? s;

export const ACTIVITY_LABEL: Record<Activity["kind"], string> = {
  call: "Call",
  meeting: "Meeting",
  note: "Note",
  email: "Email",
  whatsapp: "WhatsApp",
  document: "Document",
  stage: "Stage change",
  invoice: "Invoice",
};

export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function invoiceTotals(items: InvoiceItem[], gstRate: number) {
  const sub = items.reduce(
    (n, i) => n + (Number(i.qty) || 0) * (Number(i.rate) || 0),
    0,
  );
  const gst = Math.round(sub * (Number(gstRate) || 0)) / 100;
  return { sub, gst, total: sub + gst };
}

/** wa.me link: opens WhatsApp with the number (Indian numbers get 91 in front). */
export function waLink(phone: string, text = "") {
  const digits = phone.replace(/\D/g, "");
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** Google Calendar "add event" link for a follow-up (30 minutes). */
export function calendarLink(title: string, dueIso: string, details = "") {
  const start = new Date(dueIso);
  const end = new Date(start.getTime() + 30 * 60_000);
  const f = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${f(start)}/${f(end)}&details=${encodeURIComponent(details)}`;
}

/** Opens a printable invoice in a new window; the browser's Print dialog saves it as PDF. */
export function printInvoice(
  inv: Invoice,
  c: Contact,
  from: { name: string; email: string },
) {
  const t = invoiceTotals(inv.items, inv.gst_rate);
  const esc = (s: string) =>
    s.replace(
      /[&<>"]/g,
      (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!,
    );
  const rows = inv.items
    .map(
      (i) =>
        `<tr><td>${esc(i.desc)}</td><td class=r>${i.qty}</td><td class=r>${inr(i.rate)}</td><td class=r>${inr(i.qty * i.rate)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html><head><meta charset=utf-8><title>Invoice ${inv.invoice_no}</title>
<style>body{font:14px system-ui,sans-serif;margin:40px;color:#111}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:20px}
td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}.r{text-align:right}.muted{color:#666}.tot td{font-weight:600;border:0}</style></head>
<body><h1>Invoice #${inv.invoice_no}</h1><div class=muted>Date: ${inv.issue_date}${inv.due_date ? ` · Due: ${inv.due_date}` : ""}</div>
<p><b>From</b><br>${esc(from.name)}<br>${esc(from.email)}</p>
<p><b>Bill to</b><br>${esc(c.name)}${c.pan ? `<br>PAN: ${esc(c.pan)}` : ""}${c.email ? `<br>${esc(c.email)}` : ""}${c.phone ? `<br>${esc(c.phone)}` : ""}</p>
<table><tr><th>Item</th><th class=r>Qty</th><th class=r>Rate</th><th class=r>Amount</th></tr>${rows}
<tr class=tot><td colspan=3 class=r>Subtotal</td><td class=r>${inr(t.sub)}</td></tr>
${inv.gst_rate ? `<tr class=tot><td colspan=3 class=r>GST ${inv.gst_rate}%</td><td class=r>${inr(t.gst)}</td></tr>` : ""}
<tr class=tot><td colspan=3 class=r>Total</td><td class=r>${inr(t.total)}</td></tr></table>
${inv.note ? `<p class=muted>${esc(inv.note)}</p>` : ""}<p class=muted>Status: ${inv.status}${inv.paid_on ? ` on ${inv.paid_on}` : ""}</p>
<script>window.print()</script></body></html>`;
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(html);
  w.document.close();
}
