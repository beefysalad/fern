import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { desktopUrl, getFernDesktop, googleActionNow, googleClickAction, shouldIntercept, signedOutPath, type FernDesktop } from "./desktop";

const ready: FernDesktop = { version: "0.1.0", ready: true, token: "TESTTOKEN" };
const ORIGIN = "https://fernlife.site";

describe("desktopUrl", () => {
  it("builds a URL that parses back to the path, the token and every param", () => {
    const url = new URL(desktopUrl("/desktop/open", { url: "https://example.com/a?b=1&c=2#frag" }, ready, ORIGIN));
    expect(url.origin).toBe(ORIGIN);
    expect(url.pathname).toBe("/desktop/open");
    expect(url.searchParams.get("t")).toBe("TESTTOKEN");
    expect(url.searchParams.get("url")).toBe("https://example.com/a?b=1&c=2#frag");
    expect(url.hash).toBe("");
  });

  it("always includes the token, last", () => {
    expect(desktopUrl("/desktop/start-google", {}, ready, ORIGIN)).toBe(`${ORIGIN}/desktop/start-google?t=TESTTOKEN`);
  });

  it("throws when the shell is not ready or has no token", () => {
    expect(() => desktopUrl("/desktop/start-google", {}, { version: "1", ready: false }, ORIGIN)).toThrow();
    expect(() => desktopUrl("/desktop/start-google", {}, { version: "1", ready: true }, ORIGIN)).toThrow();
    expect(() => desktopUrl("/desktop/start-google", {}, { version: "1", ready: true, token: "" }, ORIGIN)).toThrow();
  });

  it("only builds the three sentinel paths, never an arbitrary destination", () => {
    for (const path of ["/today", "//example.test/foo", "https://example.test/foo", "/desktop/open/", "/desktop/confirm", "desktop/open", "/desktop/open?x=1", "", "/DESKTOP/OPEN"]) {
      expect(() => desktopUrl(path, {}, ready, ORIGIN), path).toThrow();
    }
    for (const path of ["/desktop/start-google", "/desktop/connect-calendar", "/desktop/open"]) {
      expect(() => desktopUrl(path, {}, ready, ORIGIN), path).not.toThrow();
    }
  });

  it("refuses an origin override that is not this page's origin when run in a browser", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { value: { location: { origin: "https://fernlife.site" } }, configurable: true });
    try {
      expect(() => desktopUrl("/desktop/start-google", {}, ready, "https://evil.example")).toThrow();
      expect(desktopUrl("/desktop/start-google", {}, ready, "https://fernlife.site")).toContain("https://fernlife.site/");
      expect(desktopUrl("/desktop/start-google", {}, ready)).toContain("https://fernlife.site/");
    } finally {
      if (original) Object.defineProperty(globalThis, "window", original);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  it("produces exactly the URLs the Rust parser's fixture lists", () => {
    const fixture = JSON.parse(readFileSync("src-tauri/tests/fixtures/sentinel-urls.json", "utf8")) as {
      origin: string;
      token: string;
      urls: { path: string; params: Record<string, string>; url: string }[];
    };
    expect(fixture.urls.length).toBeGreaterThanOrEqual(4);
    const desktop: FernDesktop = { version: "0.1.0", ready: true, token: fixture.token };
    for (const entry of fixture.urls) {
      expect(desktopUrl(entry.path, entry.params, desktop, fixture.origin)).toBe(entry.url);
    }
  });
});

describe("getFernDesktop", () => {
  it("is null outside the desktop app", () => {
    expect(getFernDesktop()).toBeNull();
  });
});

describe("googleClickAction", () => {
  it("stays in the browser without the desktop object", () => {
    expect(googleClickAction({ present: false, ready: false })).toBe("browser");
  });
  it("hands off to the shell once it is ready", () => {
    expect(googleClickAction({ present: true, ready: true })).toBe("desktop");
  });
  it("waits while the shell is present but not ready", () => {
    expect(googleClickAction({ present: true, ready: false })).toBe("wait");
  });
});

describe("googleActionNow", () => {
  const withMarker = (marker: FernDesktop | undefined, run: () => void) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { value: { fernDesktop: marker }, configurable: true });
    try {
      run();
    } finally {
      if (original) Object.defineProperty(globalThis, "window", original);
      else Reflect.deleteProperty(globalThis, "window");
    }
  };

  it("reads the live marker, so a stale render cannot start the browser flow in the app", () => {
    withMarker({ version: "1", ready: false }, () => expect(googleActionNow()).toBe("wait"));
    withMarker({ version: "1", ready: true }, () => expect(googleActionNow()).toBe("wait"));
    withMarker({ version: "1", ready: true, token: "T" }, () => expect(googleActionNow()).toBe("desktop"));
    withMarker(undefined, () => expect(googleActionNow()).toBe("browser"));
  });
});

describe("shouldIntercept", () => {
  it("leaves plain same-origin links alone", () => {
    for (const href of [`${ORIGIN}/today`, `${ORIGIN}/tasks?x=1`, `${ORIGIN}/about#team`, `${ORIGIN}/auth?next=%2Ftoday`]) {
      expect(shouldIntercept({ href }, ORIGIN)).toBe(false);
    }
  });
  it("catches links to another origin", () => {
    for (const href of ["https://example.com/", "http://fernlife.site/", "https://fernlife.site.evil.example/", "https://sub.fernlife.site/", `${ORIGIN}:8443/`]) {
      expect(shouldIntercept({ href }, ORIGIN)).toBe(true);
    }
  });
  it("catches same-origin links that open a new window", () => {
    expect(shouldIntercept({ href: `${ORIGIN}/terms`, target: "_blank" }, ORIGIN)).toBe(true);
    expect(shouldIntercept({ href: `${ORIGIN}/terms`, target: "_self" }, ORIGIN)).toBe(false);
  });
  it("catches the installer links, which start on this origin but redirect to GitHub", () => {
    for (const path of ["/download/mac", "/download/windows"]) {
      expect(shouldIntercept({ href: `${ORIGIN}${path}` }, ORIGIN)).toBe(true);
      expect(shouldIntercept({ href: path }, ORIGIN)).toBe(true);
    }
    // The page itself, and look-alikes, stay in the app.
    for (const href of [`${ORIGIN}/download`, `${ORIGIN}/download/`, `${ORIGIN}/download/macos`, `${ORIGIN}/download/mac/x`]) {
      expect(shouldIntercept({ href }, ORIGIN)).toBe(false);
    }
  });
  it("catches mailto, tel and script links", () => {
    for (const href of ["mailto:a@b.co", "tel:+15555550100", "javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd"]) {
      expect(shouldIntercept({ href }, ORIGIN)).toBe(true);
    }
  });
});

describe("signedOutPath", () => {
  it("sends the desktop app to sign-in and the web to the home page", () => {
    expect(signedOutPath(ready)).toBe("/auth");
    expect(signedOutPath(null)).toBe("/");
  });
});
