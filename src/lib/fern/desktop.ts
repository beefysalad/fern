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
const SENTINEL_PATHS: readonly string[] = ["/desktop/start-google", "/desktop/connect-calendar", "/desktop/open"];

export function desktopUrl(path: string, params: Record<string, string>, desktop: FernDesktop, origin?: string): string {
  if (!desktop.ready || !desktop.token) throw new Error("The desktop shell is not ready");
  // The token goes only on the three paths the shell acts on, never on an arbitrary destination.
  if (!SENTINEL_PATHS.includes(path)) throw new Error("Not a desktop sentinel path");
  // In a browser the base is this page's origin; an override is for tests and must not point anywhere else.
  const here = typeof window === "undefined" ? undefined : window.location.origin;
  if (here !== undefined && origin !== undefined && origin !== here) throw new Error("Wrong origin for a desktop URL");
  const base = origin ?? here;
  if (!base) throw new Error("No origin for a desktop URL");
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("t", desktop.token);
  return url.toString();
}

/** What the Google button does: normally the browser flow; inside the desktop app, hand off to the shell, or wait until it is ready. */
export function googleClickAction(desktop: { present: boolean; ready: boolean }): "browser" | "desktop" | "wait" {
  if (!desktop.present) return "browser";
  return desktop.ready ? "desktop" : "wait";
}

/** The same decision as `googleClickAction`, from the live marker at click time rather than from render state, which can lag behind during hydration. */
export function googleActionNow(): "browser" | "desktop" | "wait" {
  const shell = getFernDesktop();
  return googleClickAction({ present: shell !== null, ready: shell !== null && shell.ready && !!shell.token });
}

/** Same-origin links that only redirect to another site (the installers go to GitHub), which the app window would cancel. */
const REDIRECTING_PATHS: readonly string[] = ["/download/mac", "/download/windows"];

/** True for a link the app window must not follow itself: another origin, a new window, an installer redirect, or anything that is not a readable web URL. */
export function shouldIntercept(a: { href: string; target?: string }, origin: string): boolean {
  if (a.target === "_blank") return true;
  try {
    const url = new URL(a.href, origin);
    if (url.origin === new URL(origin).origin && REDIRECTING_PATHS.includes(url.pathname)) return true;
    return url.origin !== new URL(origin).origin;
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

/** Where to go after signing out: the desktop app has no use for the marketing page, so it lands on sign-in. */
export function signedOutPath(desktop: FernDesktop | null): string {
  return desktop ? "/auth" : "/";
}

/** Works whichever loads first, the page or the shell's script: it reads on mount and listens for the shell's ready event. */
export function useFernDesktop(): { present: boolean; ready: boolean } {
  const state = useSyncExternalStore(subscribe, snapshot, () => "absent");
  return { present: state !== "absent", ready: state === "ready" };
}
