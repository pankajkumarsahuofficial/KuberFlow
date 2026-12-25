"use client";

/**
 * Device lock helpers. Both the PIN and the fingerprint/face unlock live only on this device,
 * per signed-in account. Fingerprint/face uses the phone's own screen lock through WebAuthn
 * (the same system as passkeys); KuberFloww never sees the fingerprint or face data.
 */
export const pinKey = (userId: string) => `kuberflow.pin.${userId}`;
export const bioKey = (userId: string) => `kuberflow.bio.${userId}`;

const UNLOCK_PREFIX = "kuberflow.unlocked.";
const LOCK_HOUR = 4;

/** One unlock lasts for the day: the app locks again at the next 4 AM on this device's clock. */
export function nextLockTime(now: Date): number {
  const at = new Date(now);
  at.setHours(LOCK_HOUR, 0, 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** Remembered across tabs and app restarts, so closing the app does not ask for the PIN again. */
export const rememberUnlock = (userId: string) =>
  localStorage.setItem(UNLOCK_PREFIX + userId, String(nextLockTime(new Date())));

export function isUnlocked(userId: string): boolean {
  const until = Number(localStorage.getItem(UNLOCK_PREFIX + userId) ?? 0);
  const now = new Date();
  // The upper limit ignores a value saved while the device clock was wrong.
  return until > now.getTime() && until <= nextLockTime(now);
}

/** On logout: the next login on this device starts locked. */
export function forgetUnlocks() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(UNLOCK_PREFIX)) localStorage.removeItem(k);
}

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** True when this phone or computer has a built-in fingerprint, face or screen-lock check. */
export async function biometricAvailable(): Promise<boolean> {
  try {
    return typeof PublicKeyCredential !== "undefined" && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export async function enableBiometric(userId: string, email: string): Promise<void> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: "KuberFloww", id: window.location.hostname },
      user: { id: new TextEncoder().encode(userId), name: email || "KuberFloww user", displayName: email || "KuberFloww user" },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      timeout: 60000,
      attestation: "none",
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Fingerprint / face unlock was not set up.");
  localStorage.setItem(bioKey(userId), b64(cred.rawId));
}

export const biometricEnabled = (userId: string) => !!localStorage.getItem(bioKey(userId));
export const disableBiometric = (userId: string) => localStorage.removeItem(bioKey(userId));

/** Asks the device to check the fingerprint/face. Resolves true only when the check passed. */
export async function biometricUnlock(userId: string): Promise<boolean> {
  const id = localStorage.getItem(bioKey(userId));
  if (!id) return false;
  try {
    const got = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        rpId: window.location.hostname,
        allowCredentials: [{ type: "public-key", id: unb64(id) }],
        userVerification: "required",
        timeout: 60000,
      },
    });
    const flags = got ? new Uint8Array((got as PublicKeyCredential & { response: AuthenticatorAssertionResponse }).response.authenticatorData)[32] : 0;
    return !!got && ((flags ?? 0) & 0x04) !== 0; // "user verified" flag
  } catch {
    return false;
  }
}
