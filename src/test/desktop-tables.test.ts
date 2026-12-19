import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makeUser, resetDb, testDb } from "./db";

const soon = () => new Date(Date.now() + 60_000);

describe("desktop handoff tables", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("stores a sign-in code for a user", async () => {
    const user = await makeUser();
    const row = await testDb.desktopAuthCode.create({
      data: { codeHash: "hash-a", userId: user.id, challenge: "c", state: "s", expiresAt: soon() },
    });
    expect(row.consumedAt).toBeNull();
    expect(await testDb.desktopAuthCode.count()).toBe(1);
  });

  it("stores a calendar intent for a user", async () => {
    const user = await makeUser();
    const row = await testDb.desktopCalendarIntent.create({
      data: { intentHash: "hash-b", userId: user.id, expiresAt: soon() },
    });
    expect(row.consumedAt).toBeNull();
    expect(await testDb.desktopCalendarIntent.count()).toBe(1);
  });

  it("refuses a repeated code hash or intent hash", async () => {
    const user = await makeUser();
    const code = { codeHash: "same", userId: user.id, challenge: "c", state: "s", expiresAt: soon() };
    await testDb.desktopAuthCode.create({ data: code });
    await expect(testDb.desktopAuthCode.create({ data: code })).rejects.toMatchObject({ code: "P2002" });

    const intent = { intentHash: "same", userId: user.id, expiresAt: soon() };
    await testDb.desktopCalendarIntent.create({ data: intent });
    await expect(testDb.desktopCalendarIntent.create({ data: intent })).rejects.toMatchObject({ code: "P2002" });
  });

  it("deletes both tables' rows when the user is deleted", async () => {
    const user = await makeUser();
    await testDb.desktopAuthCode.create({
      data: { codeHash: "h1", userId: user.id, challenge: "c", state: "s", expiresAt: soon() },
    });
    await testDb.desktopCalendarIntent.create({ data: { intentHash: "h2", userId: user.id, expiresAt: soon() } });
    await testDb.user.delete({ where: { id: user.id } });
    expect(await testDb.desktopAuthCode.count()).toBe(0);
    expect(await testDb.desktopCalendarIntent.count()).toBe(0);
  });
});
