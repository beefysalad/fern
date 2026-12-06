import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "./db";

describe("test database helpers", () => {
  beforeEach(resetDb);
  afterEach(() => vi.unstubAllEnvs());
  afterAll(() => testDb.$disconnect());

  it("resetDb empties User after makeUser", async () => {
    const user = await makeUser();
    expect(user.id).toBeTruthy();
    expect(await testDb.user.count()).toBe(1);
    await resetDb();
    expect(await testDb.user.count()).toBe(0);
  });

  it("refuses a DATABASE_URL whose database name does not end in _test", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://localhost:5432/fern");
    vi.resetModules();
    await expect(import("./db")).rejects.toThrow(/_test/);
  });
});
