import Link from "next/link";
import { Card } from "@/components/ui";
import { BY_HAND } from "@/lib/flow";

export const metadata = { title: "Add by hand · KuberFloww" };

export default function AddPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Add by hand</h1>
        <p className="text-sm opacity-70">
          First{" "}
          <Link href="/app/sync" className="underline">
            fetch or upload
          </Link>{" "}
          what you can. Type in only what is left: pick what it is, and its form opens. To add many at once, use the template at the end of that page.
        </p>
      </div>
      {BY_HAND.map((g) => (
        <Card key={g.title} title={g.title}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {g.items.map((i) => (
              <li key={i.href}>
                <Link href={i.href} className="flex h-full flex-col rounded-lg border border-black/10 px-3 py-2 hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10">
                  <span className="text-sm font-medium">{i.title}</span>
                  <span className="text-xs opacity-70">{i.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
