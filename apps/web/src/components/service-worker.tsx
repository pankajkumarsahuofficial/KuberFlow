"use client";

import { useEffect } from "react";

/** Turns on the offline page and "Share to Kuberflow" (see public/sw.js). */
export default function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
      // The app works without it; only the offline page and file sharing are missing.
    });
  }, []);
  return null;
}
