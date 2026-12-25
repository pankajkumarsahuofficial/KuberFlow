"use client";

import { useEffect, useState } from "react";
import { ErrorNote, ghostBtnCls, inputCls } from "@/components/ui";
import { loadLoginIds, saveLoginId, type LoginSite } from "@/lib/saved-data";

const HINT: Record<LoginSite, string> = {
  incometax: "PAN or Aadhaar user ID",
  ekosh: "Employee code / user ID",
  upstox: "Mobile number or UCC",
  zerodha: "Client ID, like AB1234",
  groww: "Email or mobile number",
  kotak: "Mobile number or client code",
  axisdirect: "User ID",
};

/** The signed-in user's saved login IDs; null while loading or while the table is not set up. */
export function useLoginIds() {
  const [ids, setIds] = useState<Partial<Record<LoginSite, string>> | null>(null);
  useEffect(() => {
    void loadLoginIds().then(setIds);
  }, []);
  async function save(site: LoginSite, id: string) {
    await saveLoginId(site, id);
    setIds((x) => ({ ...x, [site]: id || undefined }));
  }
  return { ids, save };
}

const mask = (id: string) => (id.length > 5 ? `${id.slice(0, 3)}•••${id.slice(-2)}` : id);

/**
 * Login ID for a site, kept in the user's own account. There is no password box anywhere here:
 * passwords, PINs and OTPs are typed only on the site's own page.
 */
export default function LoginId({ site, name, store }: { site: LoginSite; name: string; store: ReturnType<typeof useLoginIds> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!store.ids) return null;
  const id = store.ids[site];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await store.save(site, value.trim());
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (editing)
    return (
      <form onSubmit={save} className="mt-1 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <input
            className={`${inputCls} max-w-60`}
            aria-label={`${name} login ID`}
            placeholder={HINT[site]}
            autoComplete="off"
            maxLength={100}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button className={ghostBtnCls} disabled={busy || (!value.trim() && !id)}>
            {value.trim() || !id ? "Save" : "Remove"}
          </button>
          <button type="button" className="text-xs underline opacity-70" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
        <p className="mt-1 text-xs opacity-60">Login ID only. Never type a password here; you enter it on {name}&apos;s own page.</p>
        <ErrorNote error={error} />
      </form>
    );

  const edit = () => {
    setValue(id ?? "");
    setError(null);
    setEditing(true);
  };
  if (!id)
    return (
      <button type="button" className="mt-1 text-xs underline opacity-70" onClick={edit}>
        Save my {name} login ID
      </button>
    );
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs">
      <span>
        Login ID: <span className="font-mono">{mask(id)}</span>
      </span>
      <button
        type="button"
        className="underline"
        aria-label={`Copy ${name} login ID`}
        onClick={() => {
          navigator.clipboard.writeText(id).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            },
            () => setError("Could not copy. Tap Change to see the full ID."),
          );
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <button type="button" className="underline" aria-label={`Change ${name} login ID`} onClick={edit}>
        Change
      </button>
      {error && <span className="text-red-600">{error}</span>}
    </p>
  );
}
