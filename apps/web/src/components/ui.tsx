// 16px on phones: with smaller text, iPhones zoom into the page on every tap in a field.
export const inputCls =
  "w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-base md:text-sm dark:border-white/20";
export const btnCls =
  "whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
export const ghostBtnCls = "rounded-lg border border-black/15 px-3 py-1.5 text-sm dark:border-white/20";

export function Card({ title, children, right }: { title?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-black/10 p-4 dark:border-white/15">
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="font-semibold">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="opacity-80">{label}</span>
      {children}
    </label>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="rounded-lg bg-red-100 p-2 text-sm text-red-900">{error}</p>;
}

export function Bar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const over = max > 0 && value > max;
  return (
    <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10">
      <div className={`h-2 rounded-full ${over ? "bg-red-600" : "bg-emerald-600"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** A Card, or plain content when shown inside another card. */
export function Wrap({ bare, title, children }: { bare?: boolean; title: string; children: React.ReactNode }) {
  return bare ? <div>{children}</div> : <Card title={title}>{children}</Card>;
}
