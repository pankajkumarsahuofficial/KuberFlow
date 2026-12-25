"use client";

import { useEffect } from "react";

/** In the installed app only: turns on the offline page and "Share to KuberFloww" (see public/sw.js). */
export default function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    if (!window.matchMedia("(display-mode: standalone)").matches) return;
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
      // The app works without it; only the offline page and file sharing are missing.
    });
  }, []);
  return null;
}
