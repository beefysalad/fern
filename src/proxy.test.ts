import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

const ORIGIN = "http://localhost:3000";
const at = (path: string, cookie?: string) =>
  new NextRequest(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} });

describe("proxy", () => {
  it("covers Passwords and redirects signed-out visits back to it after sign-in", () => {
    expect(unstable_doesMiddlewareMatch({ config, url: "/passwords" })).toBe(true);
    expect(unstable_doesMiddlewareMatch({ config, url: "/passwords/nested" })).toBe(true);
    expect(proxy(at("/passwords")).headers.get("location")).toBe(`${ORIGIN}/auth?next=%2Fpasswords`);
  });

  it("covers the OAuth consent page", () => {
    expect(unstable_doesMiddlewareMatch({ config, url: "/oauth/consent" })).toBe(true);
    expect(unstable_doesMiddlewareMatch({ config, url: "/oauth/consent?client_id=x" })).toBe(true);
  });

  it("covers only the desktop confirmation and calendar pages", () => {
    for (const path of ["/desktop/confirm", "/desktop/calendar"]) {
      expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(true);
      expect(unstable_doesMiddlewareMatch({ config, url: `${path}/nested` })).toBe(false);
    }
    for (const path of ["/desktop/open", "/desktop/start-google", "/desktop/connect-calendar"]) {
      expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(false);
    }
    const res = proxy(at("/desktop/confirm?c=x&s=y"));
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).toBe("/desktop/confirm?c=x&s=y");
  });

  it("covers the Briefings page", () => {
    expect(unstable_doesMiddlewareMatch({ config, url: "/briefings" })).toBe(true);
  });

  it("covers Virtual Home and comes back to it after sign-in", () => {
    expect(unstable_doesMiddlewareMatch({ config, url: "/virtual-home" })).toBe(true);
    expect(proxy(at("/virtual-home")).headers.get("location")).toBe(`${ORIGIN}/auth?next=%2Fvirtual-home`);
  });

  it("sends a signed-out visitor of the consent page to sign in, keeping the whole request", () => {
    const res = proxy(at("/oauth/consent?client_id=x"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/auth?next=%2Foauth%2Fconsent%3Fclient_id%3Dx`);
  });

  it("keeps a signed query with &, %, + and repeated keys intact", () => {
    const search = "?client_id=a&scope=mcp%3Aread+area%3Asleep&redirect_uri=http%3A%2F%2F127.0.0.1%3A5%2Fcb&ba_sp=a&ba_sp=b&sig=x%2By";
    const res = proxy(at(`/oauth/consent${search}`));
    const next = new URL(res.headers.get("location")!).searchParams.get("next");
    expect(next).toBe(`/oauth/consent${search}`);
  });

  it("lets a visitor with a session cookie through", () => {
    const res = proxy(at("/oauth/consent?client_id=x", "better-auth.session_token=abc"));
    expect(res.headers.get("location")).toBeNull();
  });
});
