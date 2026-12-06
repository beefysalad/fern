import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ORDER } from "@/lib/fern/data";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { provisionUser } from "./provision";
import { updateTimeZone } from "./preferences";

describe("user provisioning", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("creates preference and four lists for a new user", async () => {
    const user = await makeUser();
    await provisionUser(user.id);
    expect(await testDb.preference.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({
      timeZone: "UTC", theme: "SYSTEM", widgetOrder: DEFAULT_ORDER, monthlyBudgetCents: 0,
    });
    expect(await testDb.list.findMany({ where: { userId: user.id }, select: { name: true, color: true }, orderBy: { name: "asc" } })).toEqual([
      { name: "Health", color: "#0f7b6c" },
      { name: "Home", color: "#d9730d" },
      { name: "Personal", color: "#9065b0" },
      { name: "Work", color: "#2383e2" },
    ]);
  });

  it("is idempotent when run twice", async () => {
    const user = await makeUser();
    await provisionUser(user.id);
    await provisionUser(user.id);
    expect(await testDb.preference.count({ where: { userId: user.id } })).toBe(1);
    expect(await testDb.list.count({ where: { userId: user.id } })).toBe(4);
  });

  it("does not overwrite an existing preference", async () => {
    const user = await makeUser();
    await provisionUser(user.id);
    await testDb.preference.update({ where: { userId: user.id }, data: { theme: "DARK", timeZone: "Asia/Singapore" } });
    await provisionUser(user.id);
    expect(await testDb.preference.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({ theme: "DARK", timeZone: "Asia/Singapore" });
  });

  it("does not recreate a list the user deleted", async () => {
    const user = await makeUser();
    await provisionUser(user.id);
    await testDb.list.delete({ where: { userId_name: { userId: user.id, name: "Home" } } });
    await provisionUser(user.id);
    expect(await testDb.list.count({ where: { userId: user.id } })).toBe(3);
  });

  it("rejects an invalid time zone", async () => {
    const user = await makeUser();
    await provisionUser(user.id);
    await expect(updateTimeZone(user.id, "Mars/Base")).rejects.toThrow(/time zone/i);
    expect(await testDb.preference.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({ timeZone: "UTC" });
  });

  it("updates only the selected user's time zone", async () => {
    const first = await makeUser();
    const second = await makeUser();
    await provisionUser(first.id);
    await provisionUser(second.id);
    await updateTimeZone(first.id, "America/Los_Angeles");
    expect(await testDb.preference.findUniqueOrThrow({ where: { userId: first.id } })).toMatchObject({ timeZone: "America/Los_Angeles" });
    expect(await testDb.preference.findUniqueOrThrow({ where: { userId: second.id } })).toMatchObject({ timeZone: "UTC" });
  });

  it("is idempotent for concurrent provisioning calls", async () => {
    const user = await makeUser();
    await Promise.all(Array.from({ length: 5 }, () => provisionUser(user.id)));
    expect(await testDb.preference.count({ where: { userId: user.id } })).toBe(1);
    expect(await testDb.list.count({ where: { userId: user.id } })).toBe(4);
  });
});
