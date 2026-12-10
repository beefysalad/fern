import { z } from "zod";

export const HABIT_COLORS = ["#0f7b6c", "#2383e2", "#7a2fc2", "#d9730d", "#d44c47", "#b7791f"] as const;
export const HABIT_ICONS = ["flame", "drop", "book", "dumbbell", "sun", "pen", "pulse", "moon"] as const;
export type HabitIcon = (typeof HABIT_ICONS)[number];

const optionalInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

export const habitInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  schedule: z.enum(["DAILY", "WEEKDAYS", "DAYS", "WEEKLY"]),
  /** Weekdays for the DAYS schedule, 0 = Sunday to 6 = Saturday. */
  days: z.array(z.number().int().min(0).max(6)).max(7),
  weeklyTarget: optionalInt(1, 7),
  target: optionalInt(1, 10_000_000),
  unit: z.string().trim().max(24).nullable(),
  step: optionalInt(1, 10_000_000),
  timeMinutes: optionalInt(0, 1439),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  icon: z.enum(HABIT_ICONS),
}).strict().superRefine((habit, ctx) => {
  if (habit.schedule === "DAYS" && habit.days.length === 0) ctx.addIssue({ code: "custom", path: ["days"], message: "Pick at least one day" });
  if (habit.schedule === "WEEKLY" && habit.weeklyTarget == null) ctx.addIssue({ code: "custom", path: ["weeklyTarget"], message: "Say how many times a week" });
}).transform((habit) => ({
  ...habit,
  days: habit.schedule === "DAYS" ? [...new Set(habit.days)].sort((a, b) => a - b) : [],
  weeklyTarget: habit.schedule === "WEEKLY" ? habit.weeklyTarget : null,
  unit: habit.target == null ? null : habit.unit || null,
  // A quick-add button needs a size, so an amount habit without one gets an eighth of the target.
  step: habit.target == null ? null : habit.step ?? Math.max(1, Math.round(habit.target / 8)),
}));
export type HabitInput = z.input<typeof habitInputSchema>;
export type HabitConfig = z.output<typeof habitInputSchema>;

export const defaultHabit = (name: string): HabitInput => ({
  name, schedule: "DAILY", days: [], weeklyTarget: null, target: null, unit: null, step: null, timeMinutes: null, color: HABIT_COLORS[2], icon: "flame",
});

export type HabitAction = { type: "toggle" } | { type: "done" } | { type: "add"; amount: number; refuseIfSkipped?: boolean } | { type: "skip" } | { type: "open" } | { type: "skip-set" };
export const habitActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("toggle") }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("add"), amount: z.number().int().min(-10_000_000).max(10_000_000).refine((n) => n !== 0), refuseIfSkipped: z.boolean().optional() }),
  z.object({ type: z.literal("skip") }),
  z.object({ type: z.literal("open") }),
  z.object({ type: z.literal("skip-set") }),
]);
