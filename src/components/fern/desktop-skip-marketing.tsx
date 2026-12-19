"use client";

import { useEffect } from "react";
import { getFernDesktop, signedOutPath } from "@/lib/fern/desktop";

/**
 * The marketing pages are for the web. In the desktop app any link that lands on one (the logo, "Go home", a footer link)
 * goes to sign-in instead. Signed-in people never reach these pages: the proxy sends them to /today first.
 */
export function DesktopSkipMarketing() {
  useEffect(() => {
    const desktop = getFernDesktop();
    if (desktop) window.location.replace(signedOutPath(desktop));
  }, []);
  return null;
}
