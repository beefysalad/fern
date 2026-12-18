import { useSyncExternalStore } from "react";

/** What the Fern desktop shell puts on `window`: a guarded script sets it, and fills in `token` once a trusted page has loaded. */
export type FernDesktop = { version: string; ready: boolean; token?: string };

declare global {
  interface Window {
    fernDesktop?: FernDesktop;
  }
}

const READY_EVENT = "fern-desktop-ready";

export function getFernDesktop(): FernDesktop | null {
  return typeof window === "undefined" ? null : (window.fernDesktop ?? null);
}

/**
 * The one way to build a URL the shell acts on (a "sentinel"). Built with `URL` + `searchParams.set`, with the shell's token last;
 * never assemble one by hand. The shell loads none of them: it reads the URL, checks the token, and does the thing.
 * Rust parses these in `sentinel.rs`, and `src-tauri/tests/fixtures/sentinel-urls.json` pins both sides to the same bytes.
 */
export function desktopUrl(path: string, params: Record<string, string>, desktop: FernDesktop, origin: string = window.location.origin): string {
  if (!desktop.ready || !desktop.token) throw new Error("The desktop shell is not ready");
  const url = new URL(path, origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("t", desktop.token);
  return url.toString();
}

/** What the Google button does: normally the browser flow; inside the desktop app, hand off to the shell, or wait until it is ready. */
export function googleClickAction(desktop: { present: boolean; ready: boolean }): "browser" | "desktop" | "wait" {
  if (!desktop.present) return "browser";
  return desktop.ready ? "desktop" : "wait";
}

/** True for a link the app window must not follow itself: another origin, a new window, or anything that is not a readable web URL. */
export function shouldIntercept(a: { href: string; target?: string }, origin: string): boolean {
  if (a.target === "_blank") return true;
  try {
    return new URL(a.href, origin).origin !== new URL(origin).origin;
  } catch {
    return true;
  }
}

function subscribe(notify: () => void) {
  window.addEventListener(READY_EVENT, notify);
  return () => window.removeEventListener(READY_EVENT, notify);
}

// A primitive snapshot keeps React's equality check cheap and stable: "absent" | "present" | "ready".
function snapshot(): string {
  const desktop = getFernDesktop();
  return !desktop ? "absent" : desktop.ready ? "ready" : "present";
}

/** Works whichever loads first, the page or the shell's script: it reads on mount and listens for the shell's ready event. */
export function useFernDesktop(): { present: boolean; ready: boolean } {
  const state = useSyncExternalStore(subscribe, snapshot, () => "absent");
  return { present: state !== "absent", ready: state === "ready" };
}
