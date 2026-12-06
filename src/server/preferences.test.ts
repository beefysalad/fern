import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

import { syncTimeZoneIfDefault } from "@/server/preferences";

beforeEach(resetDb);

async function userWithPreference(timeZone?: string) {
  const { id } = await makeUser();
  await testDb.preference.create({ data: { userId: id, ...(timeZone ? { timeZone } : {}) } });
  return id;
}
const zoneOf = async (userId: string) => (await testDb.preference.findUniqueOrThrow({ where: { userId } })).timeZone;

describe("syncTimeZoneIfDefault", () => {
  it("replaces the UTC default with the browser time zone", async () => {
    const id = await userWithPreference();
    await syncTimeZoneIfDefault(id, "America/Los_Angeles");
    expect(await zoneOf(id)).toBe("America/Los_Angeles");
  });

  it("never overwrites a time zone the user already has", async () => {
    const id = await userWithPreference("Asia/Manila");
    await syncTimeZoneIfDefault(id, "America/Los_Angeles");
    expect(await zoneOf(id)).toBe("Asia/Manila");
  });

  it("ignores an invalid browser time zone without throwing", async () => {
    const id = await userWithPreference();
    await expect(syncTimeZoneIfDefault(id, "Mars/Base")).resolves.toBeUndefined();
    expect(await zoneOf(id)).toBe("UTC");
  });

  it("does nothing for a user without a preference row", async () => {
    const { id } = await makeUser();
    await expect(syncTimeZoneIfDefault(id, "Asia/Manila")).resolves.toBeUndefined();
  });

  it("only touches the given user", async () => {
    const a = await userWithPreference();
    const b = await userWithPreference();
    await syncTimeZoneIfDefault(a, "Asia/Manila");
    expect(await zoneOf(b)).toBe("UTC");
  });
});
