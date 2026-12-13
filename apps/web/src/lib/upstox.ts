import "server-only";

/** Upstox developer app settings, from Vercel environment variables. Never sent to the browser. */
export const upstoxConfig = () => {
  const key = process.env.UPSTOX_API_KEY;
  const secret = process.env.UPSTOX_API_SECRET;
  return key && secret ? { key, secret } : null;
};

export const upstoxRedirect = (origin: string) => `${origin}/api/upstox/callback`;
export const STATE_COOKIE = "kf_upstox_state";
