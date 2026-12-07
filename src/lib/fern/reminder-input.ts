import { z } from "zod";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const remindTypeSchema = z.enum(["TASK", "EVENT", "BILL", "SUBSCRIPTION", "HABIT"]);
export const targetSchema = z.object({ type: remindTypeSchema, id: z.string().uuid() });

/** At most a handful of reminders per item. Up to two weeks ahead. */
export const settingSchema = z.object({
  leads: z.array(z.number().int().min(0).max(20160)).max(6),
  atMinutes: z.number().int().min(0).max(1439).nullable(),
});

export const setRemindersSchema = z.object({ target: targetSchema, setting: settingSchema, dated: z.boolean() });

export const ackSchema = z.object({
  ruleId: z.string().uuid(),
  occurrenceOn: ymd,
  action: z.enum(["read", "dismiss", "snooze"]),
  /** Wall-clock minutes to wake at. Required for snooze. */
  snoozedUntil: z.number().int().min(0).max(100_000_000).optional(),
}).refine((a) => a.action !== "snooze" || a.snoozedUntil != null, { message: "A snooze needs a wake time" });

export const readAllSchema = z.array(z.object({ ruleId: z.string().uuid(), occurrenceOn: ymd })).max(200);

export type SetRemindersInput = z.infer<typeof setRemindersSchema>;
export type AckInput = z.infer<typeof ackSchema>;
