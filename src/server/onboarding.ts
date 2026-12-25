import "server-only";
import { db } from "@/lib/db";
import { addDays, toDbDate, todayIn } from "@/lib/fern/dates";
import { habitInputSchema } from "@/lib/fern/habit-input";
import type { OnboardingInput } from "@/lib/fern/onboarding";
import { SAMPLE_SUBSCRIPTION, starterHabits, starterTasks } from "@/lib/fern/starter";

/**
 * Saves the first-run answers and the person's chosen name in one transaction.
 * `onboardedAt` is set once and never moved, so completing twice is harmless.
 * Rejects (and changes nothing) when the user has no preference row.
 */
export async function completeOnboarding(userId: string, input: OnboardingInput): Promise<void> {
  await db.$transaction(async (tx) => {
    // Lock the account first, so two submissions cannot both see "not onboarded yet" and both seed.
    await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
    const pref = await tx.preference.findUniqueOrThrow({ where: { userId }, select: { onboardedAt: true, timeZone: true } });
    await tx.user.update({ where: { id: userId }, data: { name: input.name } });
    await tx.preference.update({
      where: { userId },
      data: {
        accent: input.accent,
        useFor: input.useFor,
        wakeMinutes: input.wakeMinutes,
        sleepNeedMinutes: input.sleepNeedMinutes,
        // Left empty for someone who was not asked, so Virtual Home still asks them.
        ...(input.homeLook ? { homeLook: input.homeLook } : {}),
        // A zone the person picked sticks; left empty, the browser's zone is saved when the app first opens.
        ...(input.timeZone ? { timeZone: input.timeZone, timeZoneChosen: true } : {}),
        onboardedAt: pref.onboardedAt ?? new Date(),
      },
    });
    // Starter content, once: only the first time, and only for an account that has none of its own yet.
    if (!pref.onboardedAt) await seedStarter(tx, userId, input, input.timeZone || pref.timeZone);
  });
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

const LIST_COLOR: Record<string, string> = { Work: "#2383e2", Personal: "#9065b0", Health: "#0f7b6c", Home: "#d9730d" };

/** A sample so the Money page is not blank: one subscription, and a monthly budget if none is set. Both are theirs to change. */
const SAMPLE_BUDGET_CENTS = 200000;

async function seedStarter(tx: Tx, userId: string, input: OnboardingInput, timeZone: string): Promise<void> {
  // An account that already has any tasks, habits or subscriptions is someone's real data: add nothing at all.
  const [tasks, habits, subs] = await Promise.all([
    tx.task.count({ where: { userId } }), tx.habit.count({ where: { userId } }), tx.subscription.count({ where: { userId } }),
  ]);
  if (tasks + habits + subs > 0) return;
  const today = todayIn(timeZone);
  const starters = starterTasks(input.useFor);
  const idOf = new Map<string, string>();
  for (const name of new Set(starters.map((t) => t.list))) {
    const list = await tx.list.upsert({ where: { userId_name: { userId, name } }, create: { userId, name, color: LIST_COLOR[name] ?? "#9065b0" }, update: {}, select: { id: true } });
    idOf.set(name, list.id);
  }
  for (const t of starters) {
    await tx.task.create({ data: { userId, title: t.title, listId: idOf.get(t.list), dueDate: toDbDate(addDays(today, t.dueOffset)) } });
  }
  for (const [position, habit] of starterHabits(input.useFor).entries()) {
    await tx.habit.create({ data: { userId, position, ...habitInputSchema.parse(habit) } });
  }
  await tx.subscription.create({
    data: { userId, name: SAMPLE_SUBSCRIPTION.name, amountCents: SAMPLE_SUBSCRIPTION.amountCents, interval: "MONTHLY", renewsOn: toDbDate(addDays(today, SAMPLE_SUBSCRIPTION.daysUntilRenewal)) },
  });
  await tx.preference.updateMany({ where: { userId, monthlyBudgetCents: 0 }, data: { monthlyBudgetCents: SAMPLE_BUDGET_CENTS } });
}
