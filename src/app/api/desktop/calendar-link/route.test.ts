import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { google } from "better-auth/social-providers";
import { resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { auth } from "@/lib/auth";
import { POST } from "./route";
import { issueCalendarIntent } from "@/server/desktop-auth";

const ORIGIN = "http://localhost:3000";
const credentials = { email: "link@x.com", name: "Link User", password: "fern-test-password-42" };

async function signUp(email = credentials.email) {
  const response = await auth.api.signUpEmail({ body: { ...credentials, email }, headers: new Headers({ origin: ORIGIN }), asResponse: true });
  expect(response.ok).toBe(true);
  const userId = (await response.json()).user.id as string;
  const cookie = response.headers.getSetCookie().map((v) => v.split(";")[0]).join("; ");
  return { userId, cookie };
}

const post = (cookie: string | null, body: unknown, extra: Record<string, string> = {}) =>
  POST(new Request(`${ORIGIN}/api/desktop/calendar-link`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra },
    body: JSON.stringify(body),
  }));

describe("POST /api/desktop/calendar-link", () => {
  let providerCleanup: () => void;
  beforeEach(async () => {
    await resetDb();
    // Only Google's side is stubbed: the real link-social endpoint, state cookie and database run. The authorization URL is built locally.
    const context = await auth.$context;
    const provider = google({ clientId: "test-only-client", clientSecret: "test-only-secret" });
    context.socialProviders.unshift(provider);
    providerCleanup = () => context.socialProviders.shift();
  });
  afterEach(() => providerCleanup());
  afterAll(() => testDb.$disconnect());

  it("consumes the intent once and returns the Google address with the state cookie", async () => {
    const { userId, cookie } = await signUp();
    const intent = await issueCalendarIntent(userId);
    const response = await post(cookie, { intent });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const { url } = (await response.json()) as { url: string };
    const google = new URL(url);
    expect(google.origin).toBe("https://accounts.google.com");
    expect(google.searchParams.get("access_type")).toBe("offline");
    expect(google.searchParams.get("prompt")).toBe("consent");
    expect(google.searchParams.get("scope")).toContain("https://www.googleapis.com/auth/calendar.events");
    expect(response.headers.getSetCookie().join(";")).toMatch(/state/i);
    expect((await testDb.desktopCalendarIntent.findFirstOrThrow()).consumedAt).not.toBeNull();
  });

  it("sends the person back to Settings with from=desktop on success and on error", async () => {
    const { userId, cookie } = await signUp();
    // The real endpoint still runs; the spy only records what it was asked to link.
    const spy = vi.spyOn(auth.api, "linkSocialAccount");
    const response = await post(cookie, { intent: await issueCalendarIntent(userId) });
    expect(response.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
    const input = spy.mock.calls[0][0] as { body: Record<string, unknown> };
    expect(input.body).toMatchObject({
      provider: "google",
      callbackURL: "/settings?tab=connections&calendar=connected&from=desktop",
      errorCallbackURL: "/settings?tab=connections&calendar=error&from=desktop",
      additionalParams: { access_type: "offline", prompt: "consent" },
    });
    expect(input.body.scopes).toEqual(["https://www.googleapis.com/auth/calendar.events"]);
    spy.mockRestore();
  });

  it("refuses a replayed intent", async () => {
    const { userId, cookie } = await signUp();
    const intent = await issueCalendarIntent(userId);
    expect((await post(cookie, { intent })).status).toBe(200);
    expect((await post(cookie, { intent })).status).toBe(400);
  });

  it("refuses a forged, missing or malformed intent", async () => {
    const { cookie } = await signUp();
    for (const body of [{ intent: "A".repeat(43) }, { intent: "" }, {}, { intent: 5 }, "nope", { intent: "x".repeat(500) }]) {
      expect((await post(cookie, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("refuses a user other than the one the intent was minted for, without consuming it", async () => {
    const owner = await signUp("owner@x.com");
    const other = await signUp("other@x.com");
    const intent = await issueCalendarIntent(owner.userId);
    // The session user changed between the page being shown and Continue being pressed.
    expect((await post(other.cookie, { intent })).status).toBe(400);
    expect((await testDb.desktopCalendarIntent.findFirstOrThrow()).consumedAt).toBeNull();
    expect((await post(owner.cookie, { intent })).status).toBe(200);
  });

  it("answers 401 when signed out, without consuming", async () => {
    const { userId } = await signUp();
    const intent = await issueCalendarIntent(userId);
    expect((await post(null, { intent })).status).toBe(401);
    expect((await testDb.desktopCalendarIntent.findFirstOrThrow()).consumedAt).toBeNull();
  });

  it("refuses a request from another origin", async () => {
    const { userId, cookie } = await signUp();
    const intent = await issueCalendarIntent(userId);
    expect((await post(cookie, { intent }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await testDb.desktopCalendarIntent.findFirstOrThrow()).consumedAt).toBeNull();
  });

  it("never links an account for a user other than the session's, whatever the body says", async () => {
    const owner = await signUp("owner2@x.com");
    const intent = await issueCalendarIntent(owner.userId);
    const response = await post(owner.cookie, { intent, userId: "someone-else", uid: "someone-else" });
    expect(response.status).toBe(200);
    expect(await testDb.account.count({ where: { userId: "someone-else" } })).toBe(0);
  });
});
