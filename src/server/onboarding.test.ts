import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

import { completeOnboarding } from "@/server/onboarding";
import { USUAL_LOOK } from "@/lib/fern/home-look";
import type { OnboardingInput } from "@/lib/fern/onboarding";

beforeEach(resetDb);

const input: OnboardingInput = { name: "Patrick", accent: "teal", useFor: ["work", "health"], timeZone: "", wakeMinutes: 420, sleepNeedMinutes: 480 };

async function userWithPreference() {
  const { id } = await makeUser({ name: "Old Name" });
  await testDb.preference.create({ data: { userId: id } });
  return id;
}
const prefOf = (userId: string) => testDb.preference.findUniqueOrThrow({ where: { userId } });

describe("completeOnboarding", () => {
  it("saves the name, choices and onboardedAt", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, input);
    const pref = await prefOf(id);
    expect((await testDb.user.findUniqueOrThrow({ where: { id } })).name).toBe("Patrick");
    expect(pref).toMatchObject({ accent: "teal", comingFrom: null, useFor: ["work", "health"] });
    expect(pref.onboardedAt).toBeInstanceOf(Date);
  });

  it("saves the wake time and sleep goal, and a zone the person picked", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, { ...input, timeZone: "Asia/Singapore", wakeMinutes: 360, sleepNeedMinutes: 450 });
    expect(await prefOf(id)).toMatchObject({ timeZone: "Asia/Singapore", timeZoneChosen: true, wakeMinutes: 360, sleepNeedMinutes: 450 });
  });

  it("saves the character someone chose, and leaves it empty when they were not asked", async () => {
    const chose = await userWithPreference(), phone = await userWithPreference();
    await completeOnboarding(chose, { ...input, homeLook: { ...USUAL_LOOK, pet: "dog" } });
    await completeOnboarding(phone, input);
    expect((await prefOf(chose)).homeLook).toEqual({ ...USUAL_LOOK, pet: "dog" });
    expect((await prefOf(phone)).homeLook).toEqual({});
  });

  it("leaves the zone to the browser when none was picked", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, input);
    expect(await prefOf(id)).toMatchObject({ timeZone: "UTC", timeZoneChosen: false });
  });

  it("adds starter tasks and habits once, on the picked lists", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, input);
    const tasks = await testDb.task.findMany({ where: { userId: id }, include: { list: true } });
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((t) => t.list && ["Work", "Health"].includes(t.list.name))).toBe(true);
    expect(await testDb.habit.count({ where: { userId: id } })).toBe(2);
    await completeOnboarding(id, input);
    expect(await testDb.task.count({ where: { userId: id } })).toBe(tasks.length);
    expect(await testDb.habit.count({ where: { userId: id } })).toBe(2);
  });

  it("leaves an account that already has any tasks, habits or subscriptions completely alone", async () => {
    const withTask = await userWithPreference();
    await testDb.task.create({ data: { userId: withTask, title: "Mine" } });
    const withHabit = await userWithPreference();
    await testDb.habit.create({ data: { userId: withHabit, name: "Mine", position: 0 } });
    for (const id of [withTask, withHabit]) {
      await completeOnboarding(id, input);
      const [tasks, habits, subs] = await Promise.all([testDb.task.count({ where: { userId: id } }), testDb.habit.count({ where: { userId: id } }), testDb.subscription.count({ where: { userId: id } })]);
      expect([tasks, habits, subs]).toEqual([id === withTask ? 1 : 0, id === withHabit ? 1 : 0, 0]);
    }
  });

  it("adds a sample Netflix subscription and a monthly budget, and keeps a budget already set", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, input);
    expect(await testDb.subscription.findMany({ where: { userId: id } })).toMatchObject([{ name: "Netflix", amountCents: 1549, interval: "MONTHLY" }]);
    expect((await prefOf(id)).monthlyBudgetCents).toBe(200000);
    const other = await userWithPreference();
    await testDb.preference.update({ where: { userId: other }, data: { monthlyBudgetCents: 50000 } });
    await completeOnboarding(other, input);
    expect((await prefOf(other)).monthlyBudgetCents).toBe(50000);
  });

  it("creates a missing list for a starter task instead of dropping it into no list", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, { ...input, useFor: ["work"] });
    const tasks = await testDb.task.findMany({ where: { userId: id }, include: { list: true } });
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((t) => t.list?.name === "Work")).toBe(true);
  });

  it("two submissions at once seed only once", async () => {
    const id = await userWithPreference();
    await Promise.all([completeOnboarding(id, input), completeOnboarding(id, input)]);
    expect(await testDb.habit.count({ where: { userId: id } })).toBe(2);
    expect(await testDb.subscription.count({ where: { userId: id } })).toBe(1);
  });

  it("keeps the first onboardedAt when completed again", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, input);
    const first = (await prefOf(id)).onboardedAt;
    await completeOnboarding(id, { ...input, accent: "rose" });
    const pref = await prefOf(id);
    expect(pref.onboardedAt).toEqual(first);
    expect(pref.accent).toBe("rose");
  });

  it("only touches the given user", async () => {
    const a = await userWithPreference();
    const b = await userWithPreference();
    await completeOnboarding(a, input);
    expect((await prefOf(b)).onboardedAt).toBeNull();
    expect((await testDb.user.findUniqueOrThrow({ where: { id: b } })).name).toBe("Old Name");
  });

  it("rejects a user without a preference row and leaves the name alone", async () => {
    const { id } = await makeUser({ name: "Old Name" });
    await expect(completeOnboarding(id, input)).rejects.toThrow();
    expect((await testDb.user.findUniqueOrThrow({ where: { id } })).name).toBe("Old Name");
  });
});
