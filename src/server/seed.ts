import { createHash } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { addDays, toDbDate, todayIn, zonedTimeToUtc } from "@/lib/fern/dates";
import { defaultHabit, habitInputSchema, type HabitInput } from "@/lib/fern/habit-input";

type Category = "HOUSING" | "FOOD" | "TRANSPORT" | "FUN" | "HEALTH" | "OTHER";
type Kind = "MEETING" | "FOCUS" | "PERSONAL";

/** Same input, same id: seeding twice updates rows instead of duplicating them. */
function seedId(userId: string, key: string): string {
  const h = createHash("sha1").update(`${userId}:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Deterministic pseudo-random habit history: 77 seeded days followed by the last 7. */
function history(last7: number[], seed: number, p: number): number[] {
  let x = seed;
  const r = () => (x = (x * 9301 + 49297) % 233280) / 233280;
  return [...Array(77)].map((): number => (r() < p ? 1 : 0)).concat(last7);
}

const TASKS: [string, number, number | null, boolean, string][] = [
  ["Reply to landlord about lease renewal", 0, null, false, "Home"],
  ["Review Q1 roadmap draft", 0, null, false, "Work"],
  ["Submit expense report", 0, 1020, false, "Work"],
  ["Call mom", 0, 1080, false, "Personal"],
  ["Gym: lower body", 0, 450, true, "Health"],
  ["Pay electricity bill", -1, null, false, "Home"],
  ["Book dentist appointment", 1, null, false, "Health"],
  ["Order birthday gift for Sam", 3, null, false, "Personal"],
  ["Renew passport", 12, null, false, "Personal"],
];
const EVENTS: [string, number, number, number, Kind][] = [
  ["Standup", 570, 30, 0, "MEETING"],
  ["Design review", 660, 60, 0, "MEETING"],
  ["Call with Priya", 840, 30, 0, "MEETING"],
  ["1:1 with manager", 990, 30, 0, "MEETING"],
  ["Team retro", 900, 60, -1, "MEETING"],
  ["Dentist cleaning", 540, 60, 3, "PERSONAL"],
  ["Sprint planning", 600, 90, 1, "MEETING"],
  ["Q1 roadmap sync", 780, 60, 2, "MEETING"],
  ["Focus: roadmap comments", 900, 90, 2, "FOCUS"],
  ["Lunch with Sam", 720, 60, 3, "PERSONAL"],
  ["Demo prep", 630, 60, 4, "FOCUS"],
  ["Dinner with friends", 1140, 120, 5, "PERSONAL"],
  ["Flight to Lisbon", 600, 120, 6, "PERSONAL"],
];
const HABITS: [string, number[], Omit<HabitInput, "name">][] = [
  ["Read 20 minutes", history([1, 1, 0, 1, 1, 1, 0], 3, 0.62), { ...defaultHabit(""), timeMinutes: 1290, color: "#7a2fc2", icon: "book" }],
  ["Workout", history([1, 0, 1, 1, 0, 1, 1], 11, 0.55), { ...defaultHabit(""), schedule: "WEEKLY", weeklyTarget: 4, timeMinutes: 420, color: "#0f7b6c", icon: "dumbbell" }],
  ["Water, 2 litres", history([0, 1, 1, 1, 1, 1, 0], 23, 0.7), { ...defaultHabit(""), target: 2000, unit: "ml", step: 250, color: "#2383e2", icon: "drop" }],
  ["Meditate", history([0, 0, 1, 0, 1, 1, 0], 41, 0.4), { ...defaultHabit(""), schedule: "WEEKDAYS", timeMinutes: 510, color: "#d9730d", icon: "sun" }],
];
const TX: [string, Category, number, number][] = [
  ["Rent", "HOUSING", 115000, -6],
  ["Groceries", "FOOD", 9640, -5],
  ["Metro card", "TRANSPORT", 4000, -5],
  ["Dinner with Sam", "FOOD", 5820, -3],
  ["Cinema", "FUN", 2400, -3],
  ["Pharmacy", "HEALTH", 1875, -2],
  ["Coffee", "FOOD", 450, -1],
  ["Groceries", "FOOD", 7210, -1],
];
const BILLS: [string, Category, number, number, string | null][] = [
  ["Electricity", "HOUSING", 8420, -1, "Pay electricity bill"],
  ["Internet", "HOUSING", 4500, 3, null],
  ["Phone", "HOUSING", 3200, 9, null],
  ["Car insurance", "TRANSPORT", 11800, 15, null],
];
const SUBS: [string, number, number][] = [
  ["Netflix", 1549, 2],
  ["Spotify", 1199, 6],
  ["iCloud storage", 299, 11],
  ["Gym", 3900, 18],
];
const LIST_COLORS: Record<string, string> = { Work: "#2383e2", Personal: "#9065b0", Health: "#0f7b6c", Home: "#d9730d" };

/**
 * Fills one user's account with the prototype's sample content (tasks, events, habits with 84 days
 * of history, spending, bills, subscriptions and a budget). Idempotent: ids are derived from the
 * user id and each item's key. Touches only rows owned by `userId`.
 */
export async function seedUser(client: PrismaClient, userId: string, now: Date = new Date()): Promise<void> {
  await client.$transaction(async (tx) => {
    if (!(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new Error("User not found");

    const pref = await tx.preference.upsert({
      where: { userId },
      create: { userId, monthlyBudgetCents: 240000 },
      update: { monthlyBudgetCents: 240000 },
    });
    const tz = pref.timeZone;
    const today = todayIn(tz, now);

    const listIds: Record<string, string> = {};
    for (const [name, color] of Object.entries(LIST_COLORS)) {
      const list = await tx.list.upsert({ where: { userId_name: { userId, name } }, create: { userId, name, color }, update: {} });
      listIds[name] = list.id;
    }

    const taskIds = new Map<string, string>();
    for (const [i, [title, due, time, done, list]] of TASKS.entries()) {
      const id = seedId(userId, `task:${i}`);
      taskIds.set(title, id);
      const data = {
        title,
        listId: listIds[list],
        dueDate: toDbDate(addDays(today, due)),
        dueTime: time,
        status: (done ? "DONE" : "NOT_STARTED") as "DONE" | "NOT_STARTED",
        doneAt: done ? now : null,
      };
      await tx.task.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
    }

    for (const [i, [title, start, dur, day, kind]] of EVENTS.entries()) {
      const id = seedId(userId, `event:${i}`);
      const ymd = addDays(today, day);
      const data = { title, kind, startsAt: zonedTimeToUtc(ymd, start, tz), endsAt: zonedTimeToUtc(ymd, start + dur, tz) };
      await tx.event.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
    }

    for (const [i, [name, days, config]] of HABITS.entries()) {
      const habitId = seedId(userId, `habit:${i}`);
      const settings = habitInputSchema.parse({ ...config, name });
      await tx.habit.upsert({ where: { id: habitId }, create: { id: habitId, userId, position: i, ...settings }, update: { position: i, archivedAt: null, ...settings } });
      for (const [d, on] of days.entries()) {
        const date = toDbDate(addDays(today, d - (days.length - 1)));
        const id = seedId(userId, `habit:${i}:${d}`);
        const data = { status: "DONE" as const, amount: settings.target };
        if (on) await tx.habitLog.upsert({ where: { id }, create: { id, userId, habitId, date, ...data }, update: data });
        else await tx.habitLog.deleteMany({ where: { id, userId } });
      }
    }

    for (const [i, [name, category, amountCents, day]] of TX.entries()) {
      const id = seedId(userId, `tx:${i}`);
      const data = { name, category, amountCents, occurredOn: toDbDate(addDays(today, day)) };
      await tx.transaction.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
    }

    for (const [i, [name, category, amountCents, due, taskTitle]] of BILLS.entries()) {
      const id = seedId(userId, `bill:${i}`);
      const data = { name, category, amountCents, dueDate: toDbDate(addDays(today, due)), taskId: taskTitle ? (taskIds.get(taskTitle) ?? null) : null };
      await tx.bill.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      // Every sample bill reminds you the day before at 9:00, so the bell has something to show.
      const reminderId = seedId(userId, `bill:${i}:reminder`);
      await tx.reminder.upsert({ where: { id: reminderId }, create: { id: reminderId, userId, billId: id, leadMinutes: 1440, atMinutes: 540 }, update: { leadMinutes: 1440, atMinutes: 540 } });
    }

    for (const [i, [name, amountCents, renew]] of SUBS.entries()) {
      const id = seedId(userId, `sub:${i}`);
      const data = { name, amountCents, renewsOn: toDbDate(addDays(today, renew)), interval: "MONTHLY" as const };
      await tx.subscription.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      const reminderId = seedId(userId, `sub:${i}:reminder`);
      await tx.reminder.upsert({ where: { id: reminderId }, create: { id: reminderId, userId, subscriptionId: id, leadMinutes: 1440, atMinutes: 540 }, update: { leadMinutes: 1440, atMinutes: 540 } });
    }
  });
}
