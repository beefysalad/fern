"use client";

import { useEffect } from "react";
import { desktopUrl, getFernDesktop, shouldIntercept } from "@/lib/fern/desktop";

/**
 * In the desktop app only: sends a click on an external or new-window link to the default browser through the shell,
 * instead of letting the app window navigate (the shell would just cancel it). Does nothing in a normal browser.
 */
export function DesktopLinkInterceptor() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const desktop = getFernDesktop();
      if (!desktop?.ready || event.button !== 0) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (!shouldIntercept({ href: anchor.href, target: anchor.target }, window.location.origin)) return;
      // Only cancel the browser default. Let the link's own handlers (marking a reminder read, closing a panel) still run.
      event.preventDefault();
      window.location.assign(desktopUrl("/desktop/open", { url: anchor.href }, desktop));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
