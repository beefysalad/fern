import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/lib/auth";
import { resetDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

let cookieHeader = "";
vi.mock("next/headers", () => ({
  headers: async () => new Headers(cookieHeader ? { cookie: cookieHeader } : {}),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));

import { getSessionUser, requireUser, unauthorized } from "@/server/session";
import { proxy } from "@/proxy";

async function signUpAndGetCookie(email: string) {
  const { headers } = await auth.api.signUpEmail({
    body: { name: "Sess User", email, password: "correct horse battery" },
    headers: new Headers({ origin: "http://localhost:3000" }),
    returnHeaders: true,
  });
  return (headers.getSetCookie() as string[]).map((c) => c.split(";")[0]).join("; ");
}

beforeEach(async () => {
  await resetDb();
  cookieHeader = "";
});

describe("session helpers", () => {
  it("getSessionUser returns null without a cookie", async () => {
    expect(await getSessionUser()).toBeNull();
  });

  it("getSessionUser returns the user with a valid session cookie", async () => {
    cookieHeader = await signUpAndGetCookie("sess@fern.test");
    const user = await getSessionUser();
    expect(user).toMatchObject({ email: "sess@fern.test", name: "Sess User" });
    expect(typeof user?.id).toBe("string");
  });

  it("getSessionUser returns null for a forged cookie", async () => {
    cookieHeader = "better-auth.session_token=not-a-real-token.deadbeef";
    expect(await getSessionUser()).toBeNull();
  });

  it("requireUser redirects to /auth when signed out", async () => {
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT:/auth");
  });

  it("requireUser returns the user when signed in", async () => {
    cookieHeader = await signUpAndGetCookie("req@fern.test");
    await expect(requireUser()).resolves.toMatchObject({ email: "req@fern.test" });
  });

  it("unauthorized() is status 401 with a JSON error", async () => {
    const res = unauthorized();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });
});

describe("proxy", () => {
  const app = ["today", "pages", "vault", "tasks", "projects", "calendar", "habits", "money"];

  it.each(app)("redirects /%s to /auth without a session cookie", (p) => {
    const res = proxy(new NextRequest(`http://localhost:3000/${p}`));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/auth");
  });

  it("lets a request with a session cookie through (optimistic check only)", () => {
    const res = proxy(
      new NextRequest("http://localhost:3000/today", { headers: { cookie: "better-auth.session_token=x.y" } }),
    );
    expect(res.headers.get("location")).toBeNull();
  });

  it("sends a visitor with a session cookie from the landing page to /today", () => {
    const res = proxy(
      new NextRequest("http://localhost:3000/", { headers: { cookie: "better-auth.session_token=x.y" } }),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/today");
  });

  it("lets a signed-out visitor see the landing page", () => {
    const res = proxy(new NextRequest("http://localhost:3000/"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("sends a visitor with a session cookie from /about to /today", () => {
    const res = proxy(
      new NextRequest("http://localhost:3000/about", { headers: { cookie: "better-auth.session_token=x.y" } }),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/today");
  });

  it("lets a signed-out visitor see /about", () => {
    const res = proxy(new NextRequest("http://localhost:3000/about"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("matcher covers the public pages and the app routes, not /auth", async () => {
    const { config } = await import("@/proxy");
    const patterns = (Array.isArray(config.matcher) ? config.matcher : [config.matcher]) as string[];
    expect(patterns).toContain("/");
    expect(patterns).toContain("/about");
    for (const p of app) expect(patterns.some((m) => m.startsWith(`/${p}`))).toBe(true);
    expect(patterns.some((m) => m.startsWith("/auth"))).toBe(false);
  });
});
