import { db } from "@/lib/db";
import { addDays, fromDbDate, toDbDate, todayIn } from "@/lib/fern/dates";
import { ackSchema, readAllSchema, setRemindersSchema, type AckInput, type SetRemindersInput } from "@/lib/fern/reminder-input";
import { settingToRules, type ReminderAck, type ReminderRule, type RemindType } from "@/lib/fern/reminders";
import { getPreferences } from "./preferences";

const column = { TASK: "taskId", EVENT: "eventId", BILL: "billId", SUBSCRIPTION: "subscriptionId", HABIT: "habitId" } as const;

function typeOf(row: { taskId: string | null; eventId: string | null; billId: string | null; subscriptionId: string | null; habitId: string | null }): { type: RemindType; targetId: string } {
  if (row.taskId) return { type: "TASK", targetId: row.taskId };
  if (row.eventId) return { type: "EVENT", targetId: row.eventId };
  if (row.billId) return { type: "BILL", targetId: row.billId };
  if (row.subscriptionId) return { type: "SUBSCRIPTION", targetId: row.subscriptionId };
  return { type: "HABIT", targetId: row.habitId! };
}

/** Does this person own the thing a reminder would point at? */
async function ownsTarget(userId: string, type: RemindType, id: string): Promise<boolean> {
  const where = { id, userId };
  switch (type) {
    case "TASK": return !!(await db.task.findFirst({ where, select: { id: true } }));
    case "EVENT": return !!(await db.event.findFirst({ where, select: { id: true } }));
    case "BILL": return !!(await db.bill.findFirst({ where, select: { id: true } }));
    case "SUBSCRIPTION": return !!(await db.subscription.findFirst({ where, select: { id: true } }));
    case "HABIT": return !!(await db.habit.findFirst({ where: { ...where, archivedAt: null }, select: { id: true } }));
  }
}

export async function listReminders(userId: string): Promise<{ rules: ReminderRule[]; acks: ReminderAck[] }> {
  const { timeZone } = await getPreferences(userId);
  const since = toDbDate(addDays(todayIn(timeZone), -5));
  const [rules, acks] = await Promise.all([
    db.reminder.findMany({ where: { userId }, orderBy: [{ leadMinutes: "asc" }, { id: "asc" }] }),
    db.reminderAck.findMany({ where: { reminder: { userId }, occurrenceOn: { gte: since } } }),
  ]);
  return {
    rules: rules.map((r) => ({ id: r.id, ...typeOf(r), leadMinutes: r.leadMinutes, atMinutes: r.atMinutes })),
    acks: acks.map((a) => ({ reminderId: a.reminderId, occurrenceOn: fromDbDate(a.occurrenceOn), read: !!a.readAt, dismissed: a.dismissed, snoozedUntil: a.snoozedUntil })),
  };
}

/** Replaces every reminder on one item with the given setting. An empty setting turns reminders off. */
export async function setReminders(userId: string, input: SetRemindersInput): Promise<{ count: number }> {
  const { target, setting, dated } = setRemindersSchema.parse(input);
  if (!(await ownsTarget(userId, target.type, target.id))) throw new Error("Not found");
  const key = column[target.type];
  const rules = settingToRules(setting, dated);
  await db.$transaction([
    db.reminder.deleteMany({ where: { userId, [key]: target.id } }),
    db.reminder.createMany({ data: rules.map((r) => ({ userId, [key]: target.id, leadMinutes: r.leadMinutes, atMinutes: r.atMinutes })) }),
  ]);
  return { count: rules.length };
}

export async function ackReminder(userId: string, input: AckInput): Promise<void> {
  const { ruleId, occurrenceOn, action, snoozedUntil } = ackSchema.parse(input);
  const rule = await db.reminder.findFirst({ where: { id: ruleId, userId }, select: { id: true } });
  if (!rule) throw new Error("Not found");
  const now = new Date();
  const data =
    action === "snooze" ? { readAt: null, dismissed: false, snoozedUntil: snoozedUntil! }
    : action === "dismiss" ? { readAt: now, dismissed: true }
    : { readAt: now };
  const occurrence = toDbDate(occurrenceOn);
  await db.reminderAck.upsert({
    where: { reminderId_occurrenceOn: { reminderId: ruleId, occurrenceOn: occurrence } },
    create: { reminderId: ruleId, occurrenceOn: occurrence, ...data },
    update: data,
  });
}

export async function readAllReminders(userId: string, items: { ruleId: string; occurrenceOn: string }[]): Promise<{ count: number }> {
  const valid = readAllSchema.parse(items);
  const owned = new Set((await db.reminder.findMany({ where: { userId, id: { in: valid.map((i) => i.ruleId) } }, select: { id: true } })).map((r) => r.id));
  const mine = valid.filter((i) => owned.has(i.ruleId));
  const now = new Date();
  await db.$transaction(
    mine.map((i) => {
      const occurrenceOn = toDbDate(i.occurrenceOn);
      return db.reminderAck.upsert({
        where: { reminderId_occurrenceOn: { reminderId: i.ruleId, occurrenceOn } },
        create: { reminderId: i.ruleId, occurrenceOn, readAt: now },
        update: { readAt: now },
      });
    }),
  );
  return { count: mine.length };
}
