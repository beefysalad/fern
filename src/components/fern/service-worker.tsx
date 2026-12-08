"use client";

import { useEffect } from "react";

/**
 * Registers public/sw.js (offline page and notifications). Production only: in development a service worker
 * would outlive code changes and make the app confusing to work on.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
  }, []);
  return null;
}
