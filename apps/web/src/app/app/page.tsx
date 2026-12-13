const cards = [
  ["Net worth", "Accounts aur portfolio jodne ke baad dikhega"],
  ["Is mahine ka kharcha", "Phase 1 me: transactions aur budgets"],
  ["Portfolio P&L", "Phase 2 me: Upstox / Groww import"],
  ["Estimated tax", "Tax tab me abhi calculator try karein"],
];

export default function Dashboard() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Namaste 👋</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map(([title, body]) => (
          <div key={title} className="rounded-xl border border-black/10 p-4 dark:border-white/15">
            <p className="text-sm opacity-70">{title}</p>
            <p className="mt-2 text-sm">{body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
