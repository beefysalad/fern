import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { addDays, toDbDate } from "@/lib/fern/dates";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { defaultHabit } from "@/lib/fern/habit-input";
import { archiveHabit, createHabit, listHabits, logHabit, reorderHabits, toggleHabitDay, updateHabit } from "./habits";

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
    expect((await listHabits(b, today))[0].doneToday).toBe(true);
  });

  it("streak counts back from yesterday when today is not done", async () => {
    const userId = await person();
    const habit = await createHabit(userId, "Read");
    for (const n of [-3, -2, -1]) await toggleHabitDay(userId, habit.id, addDays(today, n));
    const [row] = await listHabits(userId, today);
    expect(row.cells).toHaveLength(84);
    expect(row.cells.slice(-4)).toEqual(["done", "done", "done", "open"]);
    expect(row.streak).toBe(3);
    expect(row.best).toBe(3);
    expect(row.doneToday).toBe(false);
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
    expect((await listHabits(a, today))[0].doneToday).toBe(false);
  });

  it("concurrent creates get distinct dense positions and blank names are rejected", async () => {
    const userId = await person();
    await Promise.all([createHabit(userId, "A"), createHabit(userId, "B")]);
    expect((await listHabits(userId, today)).map((h) => h.position)).toEqual([0, 1]);
    await expect(createHabit(userId, " ")).rejects.toThrow();
  });
});

describe("habit schedules and amounts", () => {
  const water = { ...defaultHabit("Water"), target: 2000, unit: "ml", step: 250 };

  it("done sets the day done once, meets a target, replaces a skip, and never un-does", async () => {
    const userId = await person();
    const plain = await createHabit(userId, "Read");
    await logHabit(userId, plain.id, today, { type: "done" });
    await logHabit(userId, plain.id, today, { type: "done" });
    await Promise.all([logHabit(userId, plain.id, today, { type: "done" }), logHabit(userId, plain.id, today, { type: "done" })]);
    expect(await testDb.habitLog.count({ where: { habitId: plain.id } })).toBe(1);
    const { id } = await createHabit(userId, water);
    await logHabit(userId, id, today, { type: "add", amount: 750 });
    await logHabit(userId, id, today, { type: "done" });
    expect((await listHabits(userId, today)).find((h) => h.id === id)).toMatchObject({ amountToday: 2000, doneToday: true });
    await logHabit(userId, id, today, { type: "done" });
    expect((await listHabits(userId, today)).find((h) => h.id === id)).toMatchObject({ amountToday: 2000, doneToday: true });
    await logHabit(userId, plain.id, today, { type: "skip" }); // done -> skip overwrites
    await logHabit(userId, plain.id, today, { type: "done" });
    expect((await listHabits(userId, today)).find((h) => h.id === plain.id)).toMatchObject({ doneToday: true, skippedToday: false });
  });

  it("stores the schedule, target and look, and fills in a step for amount habits", async () => {
    const userId = await person();
    await createHabit(userId, { ...defaultHabit("Workout"), schedule: "WEEKLY", weeklyTarget: 3, timeMinutes: 420, color: "#0f7b6c", icon: "dumbbell" });
    await createHabit(userId, { ...water, step: null });
    await createHabit(userId, { ...defaultHabit("Gym"), schedule: "DAYS", days: [5, 1, 1, 3], target: null, unit: "ignored", step: 9 });
    const [workout, drink, gym] = await listHabits(userId, today);
    expect(workout).toMatchObject({ schedule: "WEEKLY", weeklyTarget: 3, timeMinutes: 420, color: "#0f7b6c", icon: "dumbbell", streakUnit: "weeks" });
    expect(drink).toMatchObject({ target: 2000, unit: "ml", step: 250 });
    expect(gym).toMatchObject({ weekdays: [1, 3, 5], target: null, unit: null, step: null });
  });

  it("rejects incomplete or out-of-range habits", async () => {
    const userId = await person();
    const bad = [
      { ...defaultHabit("A"), schedule: "DAYS" as const, days: [] },
      { ...defaultHabit("A"), schedule: "WEEKLY" as const, weeklyTarget: null },
      { ...defaultHabit("A"), schedule: "WEEKLY" as const, weeklyTarget: 8 },
      { ...defaultHabit("A"), target: 0 },
      { ...defaultHabit("A"), timeMinutes: 1440 },
      { ...defaultHabit("A"), color: "purple" },
      { ...defaultHabit("A"), icon: "skull" as never },
      { ...defaultHabit("A"), days: [7], schedule: "DAYS" as const },
    ];
    for (const input of bad) await expect(createHabit(userId, input)).rejects.toThrow();
    expect(await testDb.habit.count()).toBe(0);
  });

  it("adds amounts toward the target, completes the habit at the target, and removes it at zero", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, water);
    await logHabit(userId, id, today, { type: "add", amount: 750 });
    let [row] = await listHabits(userId, today);
    expect(row).toMatchObject({ amountToday: 750, doneToday: false });
    expect(row.cells.at(-1)).toBe("part");
    await logHabit(userId, id, today, { type: "add", amount: 1250 });
    [row] = await listHabits(userId, today);
    expect(row).toMatchObject({ amountToday: 2000, doneToday: true, streak: 1 });
    await logHabit(userId, id, today, { type: "add", amount: -5000 });
    expect(await testDb.habitLog.count({ where: { userId } })).toBe(0);
  });

  it("toggling an amount habit logs the full target, and toggling a partial day completes it", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, water);
    await logHabit(userId, id, today, { type: "add", amount: 500 });
    await toggleHabitDay(userId, id, today);
    expect((await listHabits(userId, today))[0]).toMatchObject({ amountToday: 2000, doneToday: true });
    await toggleHabitDay(userId, id, today);
    expect(await testDb.habitLog.count({ where: { userId } })).toBe(0);
  });

  it("adding an amount to a check-off habit is refused", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, "Read");
    await expect(logHabit(userId, id, today, { type: "add", amount: 5 })).rejects.toThrow(/amount/i);
  });

  it("a skipped day keeps the streak and skipping again undoes it", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, "Read");
    await toggleHabitDay(userId, id, addDays(today, -3));
    await logHabit(userId, id, addDays(today, -2), { type: "skip" });
    await toggleHabitDay(userId, id, addDays(today, -1));
    expect((await listHabits(userId, today))[0]).toMatchObject({ streak: 2 });
    expect((await listHabits(userId, today))[0].cells.slice(-3)).toEqual(["skip", "done", "open"]);
    await logHabit(userId, id, addDays(today, -2), { type: "skip" });
    expect((await listHabits(userId, today))[0]).toMatchObject({ streak: 1 });
  });

  it("a weekly habit stays due until its target is met, and is never marked missed", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, { ...defaultHabit("Workout"), schedule: "WEEKLY", weeklyTarget: 2 });
    expect((await listHabits(userId, today))[0]).toMatchObject({ dueToday: true, weekDone: 0 });
    await toggleHabitDay(userId, id, "2026-03-02"); // Monday of this week.
    await toggleHabitDay(userId, id, "2026-03-05");
    const [row] = await listHabits(userId, today);
    expect(row).toMatchObject({ dueToday: false, weekDone: 2, streak: 1, streakUnit: "weeks" });
    expect(row.cells).not.toContain("miss");
  });

  it("a habit not scheduled today is not due, unless it was done anyway", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, { ...defaultHabit("Weekdays"), schedule: "WEEKDAYS" });
    const sunday = await listHabits(userId, "2026-03-08"); // March 8, 2026 is a Sunday.
    expect(sunday[0].dueToday).toBe(false);
    await toggleHabitDay(userId, id, "2026-03-08");
    expect((await listHabits(userId, "2026-03-08"))[0]).toMatchObject({ dueToday: true, doneToday: true });
  });

  it("updates a habit's settings without touching its history, and only for its owner", async () => {
    const a = await person(), b = await person();
    const { id } = await createHabit(a, "Read");
    await toggleHabitDay(a, id, today);
    await updateHabit(a, id, { ...defaultHabit("Read more"), target: 30, unit: "min", color: "#d9730d" });
    expect((await listHabits(a, today))[0]).toMatchObject({ name: "Read more", target: 30, unit: "min", color: "#d9730d", doneToday: true });
    await expect(updateHabit(b, id, defaultHabit("Hijacked"))).rejects.toThrow(/habit/i);
    expect((await listHabits(a, today))[0].name).toBe("Read more");
  });

  it("open clears a done, partial and skipped day, and is a no-op on an empty day", async () => {
    const userId = await person();
    const plain = await createHabit(userId, "Read");
    const { id: water2 } = await createHabit(userId, water);
    await logHabit(userId, plain.id, today, { type: "open" }); // empty day
    expect(await testDb.habitLog.count()).toBe(0);
    await logHabit(userId, plain.id, today, { type: "done" });
    await logHabit(userId, plain.id, today, { type: "open" });
    expect(await testDb.habitLog.count()).toBe(0);
    await logHabit(userId, water2, today, { type: "add", amount: 500 });
    await logHabit(userId, water2, today, { type: "open" });
    expect(await testDb.habitLog.count()).toBe(0);
    await logHabit(userId, plain.id, today, { type: "skip" });
    await logHabit(userId, plain.id, today, { type: "open" });
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("skip-set writes SKIPPED once and stays SKIPPED when repeated", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, "Read");
    await logHabit(userId, id, today, { type: "skip-set" });
    await logHabit(userId, id, today, { type: "skip-set" });
    const rows = await testDb.habitLog.findMany({ where: { habitId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("SKIPPED");
  });

  it("skip-set replaces a partial amount with SKIPPED", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, water);
    await logHabit(userId, id, today, { type: "add", amount: 500 });
    await logHabit(userId, id, today, { type: "skip-set" });
    const rows = await testDb.habitLog.findMany({ where: { habitId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "SKIPPED", amount: null });
  });

  it("add with refuseIfSkipped throws on a SKIPPED day and leaves it skipped", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, water);
    await logHabit(userId, id, today, { type: "skip-set" });
    await expect(logHabit(userId, id, today, { type: "add", amount: -1, refuseIfSkipped: true })).rejects.toThrow("That day is skipped; reopen it with done false first.");
    const rows = await testDb.habitLog.findMany({ where: { habitId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("SKIPPED");
  });

  it("a plain negative add on a SKIPPED day (no flag) still un-skips it, as before", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, water);
    await logHabit(userId, id, today, { type: "skip-set" });
    await logHabit(userId, id, today, { type: "add", amount: -1 });
    expect(await testDb.habitLog.findMany({ where: { habitId: id } })).toHaveLength(0);
  });

  it("toggle and skip behave as before", async () => {
    const userId = await person();
    const { id } = await createHabit(userId, water);
    await logHabit(userId, id, today, { type: "toggle" });
    expect(await testDb.habitLog.findMany({ where: { habitId: id } })).toMatchObject([{ status: "DONE", amount: 2000 }]);
    await logHabit(userId, id, today, { type: "toggle" });
    expect(await testDb.habitLog.count()).toBe(0);
    await logHabit(userId, id, today, { type: "skip" });
    await logHabit(userId, id, today, { type: "skip" });
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("can only log against the caller's own habit", async () => {
    const a = await person(), b = await person();
    const { id } = await createHabit(b, water);
    await expect(logHabit(a, id, today, { type: "add", amount: 250 })).rejects.toThrow(/habit/i);
    await expect(logHabit(a, id, today, { type: "skip" })).rejects.toThrow(/habit/i);
    expect(await testDb.habitLog.count()).toBe(0);
  });
});
