"use client";

import { useCallback, useEffect, useState } from "react";
import { ErrorNote, Field, Wrap, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db } from "@/lib/db";

type BrokerId = "upstox" | "zerodha" | "groww";

const BROKERS: Record<
  BrokerId,
  { name: string; appsUrl: string; appsLabel: string; steps: string[]; note: string; redirect?: boolean; action?: string }
> = {
  upstox: {
    name: "Upstox",
    appsUrl: "https://account.upstox.com/developer/apps",
    appsLabel: "account.upstox.com/developer/apps",
    steps: ["Create a new app (any name, for example KuberFloww). It is free."],
    note: "Upstox lets a personal app fetch only its owner's account, so each person saves their own.",
    redirect: true,
    action: "Connect Upstox",
  },
  zerodha: {
    name: "Zerodha",
    appsUrl: "https://developers.kite.trade/apps",
    appsLabel: "developers.kite.trade/apps",
    steps: ["Sign up with your Zerodha client ID, then create a new app of type Personal (free)."],
    note: "Kite gives your holdings and only today's trades, so keep importing the tradebook file for older trades.",
    redirect: true,
    action: "Connect Zerodha",
  },
  groww: {
    name: "Groww",
    appsUrl: "https://groww.in/trade-api/api-keys",
    appsLabel: "groww.in/trade-api/api-keys",
    steps: [
      "Groww's Trading API is a paid monthly plan; it must be active on your Groww account.",
      "Create an API key with the \"API key and secret\" option (not TOTP).",
      "Once a day, the fetch button sends you to Groww's page to log in and approve the key.",
    ],
    note: "Groww gives holdings only (valued at your average buy price). Import the Groww order history file for trades.",
    action: "Fetch Groww holdings",
  },
};

/** Lets each user save their own broker API app, so Connect works for their account. */
export default function BrokerKeys({ broker = "upstox", bare = false }: { broker?: BrokerId; bare?: boolean }) {
  const b = BROKERS[broker];
  const [saved, setSaved] = useState<{ api_key: string; updated_at: string } | null>(null);
  const [form, setForm] = useState({ key: "", secret: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await db().from("broker_credentials").select("api_key,updated_at").eq("broker", broker).maybeSingle();
    if (error) {
      setError(/does not exist|schema cache/i.test(error.message) ? "Broker settings are being set up. Please try again in a few minutes." : error.message);
      return;
    }
    setSaved(data);
  }, [broker]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    setOrigin(window.location.origin);
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    const { error } = await db().rpc("save_broker_credentials", { p_broker: broker, p_api_key: form.key, p_api_secret: form.secret });
    setBusy(false);
    if (error) return setError(error.message);
    setForm({ key: "", secret: "" });
    setMsg(`Saved. Go to Portfolio > Import trades and tap ${b.action}.`);
    await load();
  }

  async function remove() {
    setBusy(true);
    const { error } = await db().rpc("delete_broker_credentials", { p_broker: broker });
    setBusy(false);
    if (error) return setError(error.message);
    setMsg("Removed.");
    await load();
  }

  const mask = (k: string) => (k.length > 8 ? `${k.slice(0, 4)}••••${k.slice(-4)}` : "••••");

  return (
    <Wrap bare={bare} title={`Broker connection: ${b.name}`}>
      <p className="text-sm opacity-80">
        To fetch your {b.name} data automatically, create your own {b.name} API app once and save its key here. Your login still happens on{" "}
        {b.name}&apos;s own page.
      </p>
      <ol className="mt-2 list-decimal pl-5 text-sm opacity-80">
        <li>
          Open{" "}
          <a className="underline" href={b.appsUrl} target="_blank" rel="noreferrer">
            {b.appsLabel}
          </a>{" "}
          and log in.
        </li>
        {b.steps.map((t) => (
          <li key={t}>{t}</li>
        ))}
        {b.redirect && (
          <li>
            Set the Redirect URL to <code className="rounded bg-black/5 px-1 text-xs dark:bg-white/10">{origin}/api/{broker}/callback</code>
          </li>
        )}
        <li>Copy the API Key and API Secret into the boxes below and save.</li>
      </ol>
      <ErrorNote error={error} />
      {msg && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{msg}</p>}
      {saved ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            Saved key <span className="font-mono">{mask(saved.api_key)}</span>, secret hidden. Updated {new Date(saved.updated_at).toLocaleDateString("en-IN")}.
          </span>
          <button className={ghostBtnCls} onClick={remove} disabled={busy}>
            Remove
          </button>
        </div>
      ) : null}
      <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="API Key">
          <input className={inputCls} autoComplete="off" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} required />
        </Field>
        <Field label="API Secret">
          <input type="password" className={inputCls} autoComplete="off" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} required />
        </Field>
        <div className="flex items-end">
          <button className={btnCls} disabled={busy}>
            {saved ? "Replace" : "Save"}
          </button>
        </div>
      </form>
      <p className="mt-2 text-xs opacity-60">
        The secret is stored encrypted (Supabase Vault) and used only on the server when you connect. It is never shown again. {b.note}
      </p>
    </Wrap>
  );
}
