import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import {
  CODE_TTL_MS, INTENT_TTL_MS, consumeCalendarIntent, issueCalendarIntent,
  issueDesktopCode, peekCalendarIntent, redeemDesktopCode, s256,
} from "./desktop-auth";

const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const state = "desktop-state";

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

async function issueCode() {
  const { id: userId } = await makeUser();
  const code = await issueDesktopCode({ userId, challenge, state });
  return { userId, code };
}

describe("desktop sign-in codes", () => {
  it("computes the S256 challenge from the PKCE test vector", () => {
    expect(s256(verifier)).toBe(challenge);
  });

  it("redeems a code only once", async () => {
    const { userId, code } = await issueCode();
    expect(await redeemDesktopCode({ code, state, verifier })).toEqual({ userId });
    expect(await redeemDesktopCode({ code, state, verifier })).toBeNull();
  });

  it("rejects a wrong verifier without consuming the code", async () => {
    const { userId, code } = await issueCode();
    expect(await redeemDesktopCode({ code, state, verifier: "wrong" })).toBeNull();
    expect(await redeemDesktopCode({ code, state, verifier })).toEqual({ userId });
  });

  it("rejects a wrong state without consuming the code", async () => {
    const { userId, code } = await issueCode();
    expect(await redeemDesktopCode({ code, state: "wrong", verifier })).toBeNull();
    expect(await redeemDesktopCode({ code, state, verifier })).toEqual({ userId });
  });

  it("rejects an unknown code", async () => {
    expect(await redeemDesktopCode({ code: "unknown", state, verifier })).toBeNull();
  });

  it("rejects an expired code", async () => {
    const { code } = await issueCode();
    expect(CODE_TTL_MS).toBe(60_000);
    vi.setSystemTime(Date.now() + CODE_TTL_MS + 1);
    expect(await redeemDesktopCode({ code, state, verifier })).toBeNull();
  });

  it("allows exactly one concurrent redemption", async () => {
    const { userId, code } = await issueCode();
    const results = await Promise.all([
      redeemDesktopCode({ code, state, verifier }),
      redeemDesktopCode({ code, state, verifier }),
    ]);
    expect(results.filter((result) => result !== null)).toEqual([{ userId }]);
  });

  it("stores only a hash of a 32-byte random code", async () => {
    const { userId, code } = await issueCode();
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(code, "base64url")).toHaveLength(32);
    const row = await testDb.desktopAuthCode.findFirstOrThrow({ where: { userId } });
    expect(row.codeHash).not.toBe(code);
    expect(row.codeHash).toBe(s256(code));
  });

  it("purges expired codes on issuance", async () => {
    const { userId, code } = await issueCode();
    vi.setSystemTime(Date.now() + CODE_TTL_MS + 1);
    const freshCode = await issueDesktopCode({ userId, challenge, state });
    expect(freshCode).not.toBe(code);
    expect(await testDb.desktopAuthCode.count()).toBe(1);
    expect(await redeemDesktopCode({ code: freshCode, state, verifier })).toEqual({ userId });
  });
});

describe("desktop calendar intents", () => {
  it("peeks without consuming and consumes only once", async () => {
    const { id: userId } = await makeUser();
    const intent = await issueCalendarIntent(userId);
    expect(await peekCalendarIntent(intent)).toEqual({ userId });
    expect(await peekCalendarIntent(intent)).toEqual({ userId });
    expect(await consumeCalendarIntent(intent, userId)).toBe(true);
    expect(await consumeCalendarIntent(intent, userId)).toBe(false);
    expect(await peekCalendarIntent(intent)).toBeNull();
  });

  it("rejects the wrong user without consuming the intent", async () => {
    const { id: userId } = await makeUser();
    const other = await makeUser();
    const intent = await issueCalendarIntent(userId);
    expect(await consumeCalendarIntent(intent, other.id)).toBe(false);
    expect(await consumeCalendarIntent(intent, userId)).toBe(true);
  });

  it("rejects an expired intent", async () => {
    const { id: userId } = await makeUser();
    const intent = await issueCalendarIntent(userId);
    expect(INTENT_TTL_MS).toBe(600_000);
    vi.setSystemTime(Date.now() + INTENT_TTL_MS + 1);
    expect(await peekCalendarIntent(intent)).toBeNull();
    expect(await consumeCalendarIntent(intent, userId)).toBe(false);
  });

  it("rejects an unknown intent", async () => {
    const { id: userId } = await makeUser();
    expect(await peekCalendarIntent("unknown")).toBeNull();
    expect(await consumeCalendarIntent("unknown", userId)).toBe(false);
  });

  it("stores only a hash of the intent and purges expired intents on issuance", async () => {
    const { id: userId } = await makeUser();
    const intent = await issueCalendarIntent(userId);
    expect(intent).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = await testDb.desktopCalendarIntent.findFirstOrThrow({ where: { userId } });
    expect(row.intentHash).not.toBe(intent);
    expect(row.intentHash).toBe(s256(intent));
    vi.setSystemTime(Date.now() + INTENT_TTL_MS + 1);
    const freshIntent = await issueCalendarIntent(userId);
    expect(freshIntent).not.toBe(intent);
    expect(await testDb.desktopCalendarIntent.count()).toBe(1);
    expect(await peekCalendarIntent(freshIntent)).toEqual({ userId });
  });

  it("allows exactly one concurrent consumption", async () => {
    const { id: userId } = await makeUser();
    const intent = await issueCalendarIntent(userId);
    const results = await Promise.all([
      consumeCalendarIntent(intent, userId),
      consumeCalendarIntent(intent, userId),
    ]);
    expect(results.filter(Boolean)).toEqual([true]);
  });
});
