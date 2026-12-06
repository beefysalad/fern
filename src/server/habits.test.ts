import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { addDays, toDbDate } from "@/lib/fern/dates";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { archiveHabit, createHabit, listHabits, reorderHabits, toggleHabitDay } from "./habits";

const today = "2026-03-08";
async function person() {
  const user = await makeUser();
  await testDb.preference.create({ data: { userId: user.id, timeZone: "America/Los_Angeles" } });
  return user.id;
}
beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-09T06:30:00Z")); // Still March 8 in Los Angeles.
});
afterEach(() => vi.useRealTimers());

describe("habits", () => {
  it("user A cannot read, toggle, archive or reorder user B's habits", async () => {
    const a = await person(), b = await person();
    const habit = await createHabit(b, "Private");
    await toggleHabitDay(b, habit.id, today);
    expect(await listHabits(a, today)).toEqual([]);
    await expect(toggleHabitDay(a, habit.id, today)).rejects.toThrow(/habit/i);
    await expect(archiveHabit(a, habit.id)).rejects.toThrow(/habit/i);
    await expect(reorderHabits(a, [habit.id])).rejects.toThrow(/order/i);
    expect((await listHabits(b, today))[0].days.at(-1)).toBe(true);
  });

  it("streak counts back from yesterday when today is not done", async () => {
    const userId = await person();
    const habit = await createHabit(userId, "Read");
    for (const n of [-3, -2, -1]) await toggleHabitDay(userId, habit.id, addDays(today, n));
    const [row] = await listHabits(userId, today);
    expect(row.days).toHaveLength(84);
    expect(row.days.every((v) => typeof v === "boolean")).toBe(true);
    expect(row.streak).toBe(3);
    expect(row.best).toBe(3);
    expect(row.days.at(-1)).toBe(false);
    await toggleHabitDay(userId, habit.id, today);
    expect((await listHabits(userId, today))[0].streak).toBe(4);
  });

  it("rejects future dates in the user's time zone", async () => {
    const userId = await person();
    const habit = await createHabit(userId, "Read");
    await expect(toggleHabitDay(userId, habit.id, "2026-03-09")).rejects.toThrow(/future/i);
    await expect(toggleHabitDay(userId, habit.id, "2026-02-30")).rejects.toThrow(/date/i);
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("archive hides but keeps logs", async () => {
    const userId = await person();
    const habit = await createHabit(userId, "Read");
    await toggleHabitDay(userId, habit.id, today);
    await archiveHabit(userId, habit.id);
    expect(await listHabits(userId, today)).toEqual([]);
    expect(await testDb.habitLog.count({ where: { userId, habitId: habit.id } })).toBe(1);
    await expect(toggleHabitDay(userId, habit.id, today)).rejects.toThrow(/habit/i);
  });

  it("reorder assigns dense positions", async () => {
    const userId = await person();
    const a = await createHabit(userId, "A"), b = await createHabit(userId, "B"), c = await createHabit(userId, "C");
    await reorderHabits(userId, [c.id, a.id, b.id]);
    expect((await listHabits(userId, today)).map((h) => [h.id, h.position])).toEqual([[c.id, 0], [a.id, 1], [b.id, 2]]);
    await expect(reorderHabits(userId, [a.id, a.id, c.id])).rejects.toThrow(/order/i);
    await expect(reorderHabits(userId, [a.id])).rejects.toThrow(/order/i);
  });

  it("best includes runs older than the 84-day display window", async () => {
    const userId = await person();
    const habit = await createHabit(userId, "Read");
    await testDb.habitLog.createMany({ data: Array.from({ length: 90 }, (_, i) => ({ userId, habitId: habit.id, date: toDbDate(addDays(today, i - 100)) })) });
    const [row] = await listHabits(userId, today);
    expect(row.best).toBe(90);
    expect(row.streak).toBe(0);
  });

  it("toggle twice removes the log and concurrent toggles serialize", async () => {
    const userId = await person();
    const habit = await createHabit(userId, "Read");
    await Promise.all([toggleHabitDay(userId, habit.id, today), toggleHabitDay(userId, habit.id, today)]);
    expect(await testDb.habitLog.count({ where: { userId } })).toBe(0);
  });

  it("does not include another user's mislinked log in a habit", async () => {
    const a = await person(), b = await person();
    const habit = await createHabit(a, "A");
    await testDb.habitLog.create({ data: { userId: b, habitId: habit.id, date: toDbDate(today) } });
    expect((await listHabits(a, today))[0].days.at(-1)).toBe(false);
  });

  it("concurrent creates get distinct dense positions and blank names are rejected", async () => {
    const userId = await person();
    await Promise.all([createHabit(userId, "A"), createHabit(userId, "B")]);
    expect((await listHabits(userId, today)).map((h) => h.position)).toEqual([0, 1]);
    await expect(createHabit(userId, " ")).rejects.toThrow();
  });
});
