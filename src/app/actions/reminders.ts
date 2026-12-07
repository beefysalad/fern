"use server";

import { ackSchema, readAllSchema, setRemindersSchema, type AckInput, type SetRemindersInput } from "@/lib/fern/reminder-input";
import { ackReminder, listReminders, readAllReminders, setReminders } from "@/server/reminders";
import { requireUser } from "@/server/session";

export async function fetchReminders() {
  const user = await requireUser();
  return listReminders(user.id);
}
export async function saveReminders(input: SetRemindersInput) {
  const user = await requireUser();
  return setReminders(user.id, setRemindersSchema.parse(input));
}
export async function ackReminderAction(input: AckInput) {
  const user = await requireUser();
  return ackReminder(user.id, ackSchema.parse(input));
}
export async function readAllRemindersAction(items: { ruleId: string; occurrenceOn: string }[]) {
  const user = await requireUser();
  return readAllReminders(user.id, readAllSchema.parse(items));
}
