import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));
vi.stubEnv("TURNSTILE_SECRET_KEY", "1x0000000000000000000000000000000AA");

const body = { email: "a@x.com", name: "Fern User", password: "fern-test-password-42" };

describe("Better Auth with Turnstile enabled", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("rejects email sign-up and sign-in that carry no captcha token", async () => {
    // The captcha plugin runs on incoming HTTP requests, so go through the real handler.
    const { auth } = await import("./auth");
    const post = (path: string, payload: object) =>
      auth.handler(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: "POST",
          headers: { origin: "http://localhost:3000", "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );

    const up = await post("/sign-up/email", body);
    expect(up.ok).toBe(false);
    expect(await up.json()).toMatchObject({ code: "MISSING_RESPONSE" });
    expect(await testDb.user.count()).toBe(0);

    const inn = await post("/sign-in/email", { email: body.email, password: body.password });
    expect(inn.ok).toBe(false);
    expect(await inn.json()).toMatchObject({ code: "MISSING_RESPONSE" });
  });
});
