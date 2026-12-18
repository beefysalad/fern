import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));
const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

import { POST } from "./route";
import { s256 } from "@/server/desktop-auth";

const post = (headers: Record<string, string> = {}) => POST(new Request("http://localhost:3000/api/desktop/calendar-intent", { method: "POST", headers }));

describe("POST /api/desktop/calendar-intent", () => {
  beforeEach(async () => {
    await resetDb();
    getSession.mockReset();
  });
  afterAll(() => testDb.$disconnect());

  it("answers 401 JSON when signed out, and mints nothing", async () => {
    getSession.mockResolvedValue(null);
    const response = await post();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(await testDb.desktopCalendarIntent.count()).toBe(0);
  });

  it("mints an opaque intent bound to the signed-in user, stored only as a hash, no-store", async () => {
    const user = await makeUser({ email: "cal@x.com" });
    getSession.mockResolvedValue({ user: { id: user.id } });
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const { intent } = (await response.json()) as { intent: string };
    expect(intent).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = await testDb.desktopCalendarIntent.findFirstOrThrow();
    expect(row.userId).toBe(user.id);
    expect(row.intentHash).toBe(s256(intent));
    expect(row.consumedAt).toBeNull();
    expect(row.expiresAt.getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
  });

  it("refuses a request that comes from another origin", async () => {
    const user = await makeUser({ email: "cal2@x.com" });
    getSession.mockResolvedValue({ user: { id: user.id } });
    const response = await post({ origin: "https://evil.example" });
    expect(response.status).toBe(403);
    expect(await testDb.desktopCalendarIntent.count()).toBe(0);
  });
});
