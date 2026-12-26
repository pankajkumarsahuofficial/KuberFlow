"use client";

import { useCallback, useEffect, useState } from "react";
import { ErrorNote, Wrap, btnCls, ghostBtnCls, inputCls } from "@/components/ui";
import { db } from "@/lib/db";

/** Lets the user save an Upstox Analytics Token (read-only, valid one year) so trades sync without logging in each time. */
export default function UpstoxAnalyticsToken({ bare = false, onSaved }: { bare?: boolean; onSaved?: () => void }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await db().from("broker_credentials").select("updated_at").eq("broker", "upstox_analytics").maybeSingle();
    setSaved(data?.updated_at ?? null);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await db().rpc("save_broker_credentials", { p_broker: "upstox_analytics", p_api_key: "analytics-token", p_api_secret: token.trim() });
    setBusy(false);
    if (error) return setError(error.message);
    setToken("");
    setMsg("Saved. Fetch without login is now shown above.");
    onSaved?.();
    await load();
  }

  async function remove() {
    const { error } = await db().rpc("delete_broker_credentials", { p_broker: "upstox_analytics" });
    if (error) return setError(error.message);
    setMsg("Removed.");
    onSaved?.();
    await load();
  }

  return (
    <Wrap bare={bare} title={"Upstox Analytics Token (read-only, valid 1 year)"}>
      <p className="text-sm opacity-80">
        Only useful if your internet connection has a fixed (static) IP: Upstox refuses this token from any IP not saved in your Upstox developer app. With it
        KuberFloww can read your holdings and trades without a login each time. It cannot place orders.
      </p>
      <ol className="mt-2 list-decimal pl-5 text-sm opacity-80">
        <li>
          Open{" "}
          <a className="underline" href="https://account.upstox.com/developer/apps" target="_blank" rel="noreferrer">
            account.upstox.com/developer/apps
          </a>{" "}
          and go to the Analytics tab.
        </li>
        <li>Tap Generate Token, copy the full token and paste it below.</li>
      </ol>
      <ErrorNote error={error} />
      {msg && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{msg}</p>}
      {saved && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>Token saved (hidden). Updated {new Date(saved).toLocaleDateString("en-IN")}.</span>
          <button className={ghostBtnCls} onClick={() => void remove()}>
            Remove
          </button>
        </div>
      )}
      <form onSubmit={save} className="mt-3 flex flex-wrap gap-3">
        <input type="password" autoComplete="off" className={`${inputCls} min-w-0 flex-1`} placeholder="Paste analytics token" aria-label="Analytics token" value={token} onChange={(e) => setToken(e.target.value)} required />
        <button className={btnCls} disabled={busy}>
          {saved ? "Replace" : "Save"}
        </button>
      </form>
      <p className="mt-2 text-xs opacity-60">Stored encrypted (Supabase Vault) and used only when you fetch from this device. Generate a new one when it expires after a year.</p>
    </Wrap>
  );
}
