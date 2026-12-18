import { randomBytes } from "node:crypto";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb, testDb } from "@/test/db";

const request = vi.hoisted(() => ({ cookie: "" }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("next/headers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/headers")>()),
  headers: async () => new Headers(request.cookie ? { cookie: request.cookie } : {}),
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, has: () => false }),
}));

import { auth } from "@/lib/auth";
import { Providers } from "@/components/providers";
import { safeNext } from "@/lib/fern/safe-next";
import { s256 } from "@/server/desktop-auth";
import { confirmDesktopSignIn } from "./actions";
import ConfirmPage from "./page";

const challenge = s256(randomBytes(32).toString("base64url"));
const state = randomBytes(16).toString("base64url");

async function signIn(email: string) {
  const response = await auth.api.signUpEmail({
    body: { name: "Desktop User", email, password: "fern-desktop-password" },
    headers: new Headers({ origin: "http://localhost:3000" }),
    asResponse: true,
  });
  expect(response.ok).toBe(true);
  request.cookie = response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
  return (await response.json()).user as { id: string; email: string };
}

beforeEach(async () => {
  await resetDb();
  request.cookie = "";
});
afterAll(() => testDb.$disconnect());

async function renderConfirm(c: string | string[], s: string | string[]) {
  const page = createElement(ConfirmPage, { searchParams: Promise.resolve({ c, s }) });
  const stream = await renderToReadableStream(createElement(Providers, null, page));
  await stream.allReady;
  return new Response(stream).text();
}

describe("desktop confirmation page", () => {
  it("displays the signed-in account without issuing a code", async () => {
    const user = await signIn("displayed@fern.test");
    const html = await renderConfirm(challenge, state);
    expect(html).toContain(user.email);
    expect(html).toContain("Sign in to the Fern desktop app as");
    expect(html).toContain("Confirm");
    expect(html).toContain("Switch account");
    expect(await testDb.desktopAuthCode.count()).toBe(0);
  });

  it("refuses repeated query values without issuing a code", async () => {
    await signIn("displayed@fern.test");
    const html = await renderConfirm([challenge, challenge], state);
    expect(html).not.toContain("Switch account");
    expect(await testDb.desktopAuthCode.count()).toBe(0);
  });

  it("redirects a signed-out visitor to sign-in with the confirmation query", async () => {
    const errors: unknown[] = [];
    const stream = await renderToReadableStream(createElement(ConfirmPage, {
      searchParams: Promise.resolve({ c: challenge, s: state }),
    }), { onError: (error) => { errors.push(error); } });
    await stream.allReady;
    await new Response(stream).text();
    const next = `/desktop/confirm?${new URLSearchParams({ c: challenge, s: state })}`;
    expect(errors).toEqual([expect.objectContaining({ digest: expect.stringContaining(`/auth?next=${encodeURIComponent(next)}`) })]);
    expect(await testDb.desktopAuthCode.count()).toBe(0);
  });

  it("preserves the confirmation path after sign-in", () => {
    expect(safeNext("/desktop/confirm?c=x&s=y")).toBe("/desktop/confirm?c=x&s=y");
  });
});

describe("confirmDesktopSignIn", () => {
  it("issues a code for the displayed user with its challenge and state", async () => {
    const user = await signIn("displayed@fern.test");
    const result = await confirmDesktopSignIn({ expectedUserId: user.id, challenge, state });
    if (!result.ok) throw new Error(result.error);
    const url = new URL(result.url);
    expect(url.protocol).toBe("fern:");
    expect(url.host).toBe("auth");
    expect(url.pathname).toBe("");
    expect([...url.searchParams.keys()]).toEqual(["code", "state"]);
    expect(url.searchParams.get("state")).toBe(state);
    const code = url.searchParams.get("code")!;
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await testDb.desktopAuthCode.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: user.id, challenge, state, codeHash: s256(code), consumedAt: null });
  });

  it("refuses confirmation if the browser switched accounts since the page rendered", async () => {
    const displayed = await signIn("displayed@fern.test");
    await renderConfirm(challenge, state);
    await signIn("other@fern.test");
    expect(await confirmDesktopSignIn({ expectedUserId: displayed.id, challenge, state })).toEqual({ ok: false, error: expect.any(String) });
    expect(await testDb.desktopAuthCode.count()).toBe(0);
  });

  it.each([
    { challenge: "short" },
    { challenge: `${challenge.slice(0, -1)}=` },
    { challenge: `${challenge}\n` },
    { state: "short" },
    { state: "a".repeat(129) },
    { state: `${state}\n` },
    { state: `${state}&extra=1` },
  ])("refuses malformed input %o", async (invalid) => {
    const user = await signIn("displayed@fern.test");
    expect(await confirmDesktopSignIn({ expectedUserId: user.id, challenge, state, ...invalid })).toEqual({ ok: false, error: expect.any(String) });
    expect(await testDb.desktopAuthCode.count()).toBe(0);
  });

  it("redirects a signed-out caller to sign-in", async () => {
    await expect(confirmDesktopSignIn({ expectedUserId: "signed-out", challenge, state })).rejects.toThrow("NEXT_REDIRECT");
    expect(await testDb.desktopAuthCode.count()).toBe(0);
  });
});
