import { defaultHabit, type HabitInput } from "./habit-input";
import { LIST_OF, USE_FOR, type UseFor } from "./onboarding";
import type { ListName } from "./types";

export const WELCOME_TASK_TITLE = "Try Fern: check this off, then add a task of your own";

/** The sample subscription new accounts start with, so the Money page is not blank. */
export const SAMPLE_SUBSCRIPTION = { name: "Netflix", amountCents: 1549, daysUntilRenewal: 5 } as const;

export type StarterTask = { title: string; list: ListName; dueOffset: number };

/** One small, real thing to do per area of life, so the first Today is not empty. Each is easy to delete. */
const TASK_FOR: Record<UseFor, string> = {
  work: "Write down the one thing that would make this week a good one",
  personal: "Plan something to look forward to this weekend",
  health: "Book a check-up you have been putting off",
  home: "Pick one small job around the house and finish it",
};

/** At most five tasks: a welcome task on Today and one per picked area (all four areas when none were picked). */
export function starterTasks(useFor: readonly string[]): StarterTask[] {
  const areas = USE_FOR.filter((k) => useFor.includes(k));
  const picked = areas.length ? areas : [...USE_FOR];
  const first = LIST_OF[picked[0]];
  return [
    { title: WELCOME_TASK_TITLE, list: first, dueOffset: 0 },
    ...picked.map((k, i) => ({ title: TASK_FOR[k], list: LIST_OF[k], dueOffset: i + 1 })),
  ].slice(0, 5);
}

/** Two gentle daily habits. The water one has a daily amount so the quick-add buttons show up. */
export function starterHabits(useFor: readonly string[]): HabitInput[] {
  const move = useFor.includes("health");
  return [
    { ...defaultHabit("Water, 2 litres"), target: 2000, unit: "ml", step: 250, color: "#2383e2", icon: "drop" },
    move
      ? { ...defaultHabit("Move for 20 minutes"), schedule: "WEEKLY", weeklyTarget: 3, color: "#0f7b6c", icon: "dumbbell" }
      : { ...defaultHabit("Read for 10 minutes"), timeMinutes: 1290, color: "#7a2fc2", icon: "book" },
  ];
}

const STARTER_TASK_TITLES: ReadonlySet<string> = new Set([WELCOME_TASK_TITLE, ...Object.values(TASK_FOR)]);
const STARTER_HABIT_NAMES: ReadonlySet<string> = new Set(["Water, 2 litres", "Move for 20 minutes", "Read for 10 minutes"]);

/** Whether a task or habit is one of the examples onboarding adds, by its exact title. Renaming it makes it the person's own. */
export const isStarterTask = (title: string) => STARTER_TASK_TITLES.has(title);
export const isStarterHabit = (name: string) => STARTER_HABIT_NAMES.has(name);
