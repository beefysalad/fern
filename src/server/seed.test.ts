import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { seedUser } from "./seed";
import { parseSeedArgs } from "./seed-guard";

const NOW = new Date("2026-12-07T04:00:00Z");

async function counts(userId: string) {
  const where = { userId };
  return {
    tasks: await testDb.task.count({ where }),
    events: await testDb.event.count({ where }),
    habits: await testDb.habit.count({ where }),
    logs: await testDb.habitLog.count({ where }),
    transactions: await testDb.transaction.count({ where }),
    bills: await testDb.bill.count({ where }),
    subscriptions: await testDb.subscription.count({ where }),
    lists: await testDb.list.count({ where }),
  };
}

describe("seedUser", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("creates the sample content, with about 84 days of habit history", async () => {
    const { id } = await makeUser();
    await seedUser(testDb, id, NOW);
    const c = await counts(id);
    expect(c).toMatchObject({ tasks: 9, events: 13, habits: 4, transactions: 8, bills: 4, subscriptions: 4, lists: 4 });
    expect(c.logs).toBeGreaterThan(100);
    expect(c.logs).toBeLessThanOrEqual(4 * 84);
    expect((await testDb.preference.findUniqueOrThrow({ where: { userId: id } })).monthlyBudgetCents).toBe(240000);
    const electricity = await testDb.bill.findFirstOrThrow({ where: { userId: id, name: "Electricity" }, include: { task: true } });
    expect(electricity.task?.title).toBe("Pay electricity bill");
  });

  it("seeding twice yields identical row counts and keeps ids", async () => {
    const { id } = await makeUser();
    await seedUser(testDb, id, NOW);
    const first = await counts(id);
    const ids = (await testDb.task.findMany({ where: { userId: id }, select: { id: true }, orderBy: { id: "asc" } })).map((t) => t.id);
    await seedUser(testDb, id, NOW);
    expect(await counts(id)).toEqual(first);
    expect((await testDb.task.findMany({ where: { userId: id }, select: { id: true }, orderBy: { id: "asc" } })).map((t) => t.id)).toEqual(ids);
  });

  it("does not touch another user's rows, and two users can both be seeded", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await testDb.task.create({ data: { userId: b.id, title: "B's own task" } });
    await seedUser(testDb, a.id, NOW);
    expect(await counts(b.id)).toMatchObject({ tasks: 1, events: 0, habits: 0, bills: 0 });
    await seedUser(testDb, b.id, NOW);
    expect((await counts(a.id)).tasks).toBe(9);
    expect((await counts(b.id)).tasks).toBe(10);
  });

  it("dates the content around the user's own today and time zone", async () => {
    const { id } = await makeUser();
    await testDb.preference.create({ data: { userId: id, timeZone: "Asia/Manila" } });
    await seedUser(testDb, id, NOW); // 12:00 in Manila on 2026-12-07
    const standup = await testDb.event.findFirstOrThrow({ where: { userId: id, title: "Standup" } });
    expect(standup.startsAt.toISOString()).toBe("2026-12-07T01:30:00.000Z"); // 09:30 Manila
    const call = await testDb.task.findFirstOrThrow({ where: { userId: id, title: "Call mom" } });
    expect(call.dueDate?.toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });

  it("fails for an unknown user and writes nothing", async () => {
    await expect(seedUser(testDb, "no-such-user", NOW)).rejects.toThrow(/user not found/i);
    expect(await testDb.task.count()).toBe(0);
  });
});

describe("seed guard", () => {
  const dev = "postgresql://u@localhost:5432/fern_dev?schema=public";
  const argv = ["--user", "abc", "--yes-seed-dev"];

  it("accepts a local dev database with both flags", () => {
    expect(parseSeedArgs(argv, dev)).toEqual({ userId: "abc", databaseName: "fern_dev" });
    expect(parseSeedArgs(argv, "postgresql://u@h/fern").databaseName).toBe("fern");
    expect(parseSeedArgs(argv, "postgresql://u@h/fern_test").databaseName).toBe("fern_test");
  });

  it("rejects a missing confirmation flag or a missing user", () => {
    expect(() => parseSeedArgs(["--user", "abc"], dev)).toThrow(/--yes-seed-dev/);
    expect(() => parseSeedArgs(["--yes-seed-dev"], dev)).toThrow(/--user/);
    expect(() => parseSeedArgs(["--user", "--yes-seed-dev"], dev)).toThrow(/--user/);
  });

  it("rejects a production-looking database name and a missing URL", () => {
    expect(() => parseSeedArgs(argv, "postgresql://u@ep-cool-123-pooler.neon.tech/neondb?sslmode=require")).toThrow(/Refusing/);
    expect(() => parseSeedArgs(argv, "postgresql://u@h/fern_prod")).toThrow(/Refusing/);
    expect(() => parseSeedArgs(argv, "postgresql://u@h/production")).toThrow(/Refusing/);
    expect(() => parseSeedArgs(argv, undefined)).toThrow(/DATABASE_URL/);
  });
});
