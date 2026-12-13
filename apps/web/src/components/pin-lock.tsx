"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * App lock with a 4-6 digit PIN, kept on this device only (salted SHA-256 in localStorage).
 * It stops someone who picks up an unlocked phone; it is not a replacement for login.
 * Each signed-in account on the device has its own PIN.
 */
const OLD_KEY = "kuberflow.pin";
const keyFor = (userId: string) => `kuberflow.pin.${userId}`;
const LOCK_AFTER_MS = 5 * 60 * 1000;
const MAX_TRIES = 5;

async function hash(pin: string, salt: string) {
  const bytes = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

type Stored = { salt: string; hash: string };

const SSR = "__ssr__";
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

export default function PinLock({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  useEffect(() => {
    void createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!data.user) return router.replace("/login");
        // A PIN saved before PINs were kept per account belongs to whoever set it; ask for a fresh one.
        localStorage.removeItem(OLD_KEY);
        setUser({ id: data.user.id, email: data.user.email ?? data.user.phone ?? "" });
      });
  }, [router]);
  const KEY = user ? keyFor(user.id) : "";
  const raw = useSyncExternalStore(subscribe, () => (KEY ? localStorage.getItem(KEY) : SSR), () => SSR);
  const [justSet, setStored] = useState<Stored | null>(null);
  const stored: Stored | null | undefined =
    justSet ?? (raw === SSR ? undefined : raw ? (JSON.parse(raw) as Stored) : null);
  const [locked, setLocked] = useState(true);
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [tries, setTries] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const lock = useCallback(() => setLocked(true), []);

  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) lock();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [lock]);

  async function setNewPin(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) return setError("PIN must be 4 to 6 digits");
    if (pin !== confirm) return setError("The two PINs do not match");
    const salt = crypto.randomUUID();
    const value = { salt, hash: await hash(pin, salt) };
    localStorage.setItem(KEY, JSON.stringify(value));
    setStored(value);
    setLocked(false);
    setPin("");
    setConfirm("");
    setError(null);
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    if (!stored) return;
    if ((await hash(pin, stored.salt)) === stored.hash) {
      setLocked(false);
      setTries(0);
      setError(null);
    } else {
      const n = tries + 1;
      setTries(n);
      setError(n >= MAX_TRIES ? "Too many wrong attempts. Tap Forgot PIN to log in again and set a new PIN." : "Wrong PIN");
    }
    setPin("");
  }

  async function logOut(forgot: boolean) {
    if (forgot && KEY) localStorage.removeItem(KEY);
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  if (stored === undefined || !user) return null;
  if (stored && !locked) return <>{children}</>;

  const input =
    "w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-center text-2xl tracking-[0.5em] dark:border-white/20";
  const pinProps = {
    type: "password" as const,
    inputMode: "numeric" as const,
    maxLength: 6,
    className: input,
  };

  return (
    <div className="mx-auto flex w-full max-w-xs flex-1 flex-col justify-center gap-4 px-6 py-16">
      <img src="/icon.svg" alt="" className="mx-auto h-12 w-12" />
      <p className="text-center text-sm opacity-70">
        Signed in as <span className="font-medium">{user.email}</span>
      </p>
      {stored ? (
        <form onSubmit={unlock} className="flex flex-col gap-3">
          <h1 className="text-center text-lg font-semibold">Enter PIN</h1>
          <input {...pinProps} autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} disabled={tries >= MAX_TRIES} />
          {error && <p className="text-center text-sm text-red-600">{error}</p>}
          <button className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white" disabled={tries >= MAX_TRIES}>
            Unlock
          </button>
          <div className="flex justify-between text-sm">
            <button type="button" className="underline opacity-70" onClick={() => void logOut(true)}>
              Forgot PIN?
            </button>
            <button type="button" className="underline opacity-70" onClick={() => void logOut(false)}>
              Not you? Log out
            </button>
          </div>
          <p className="text-center text-xs opacity-60">Forgot PIN logs you out. Log in again with the email code and set a new PIN.</p>
        </form>
      ) : (
        <form onSubmit={setNewPin} className="flex flex-col gap-3">
          <h1 className="text-center text-lg font-semibold">Set a PIN to lock the app</h1>
          <input {...pinProps} autoFocus placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
          <input {...pinProps} placeholder="Repeat PIN" value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))} />
          {error && <p className="text-center text-sm text-red-600">{error}</p>}
          <button className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white">Set PIN</button>
          <button type="button" className="text-sm underline opacity-70" onClick={() => void logOut(false)}>
            Not you? Log out
          </button>
        </form>
      )}
    </div>
  );
}
