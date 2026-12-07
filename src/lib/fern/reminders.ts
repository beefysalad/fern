import { addDays, diffDays, toDbDate } from "./dates";
import { fmt } from "./utils";

export type RemindType = "TASK" | "EVENT" | "BILL" | "SUBSCRIPTION" | "HABIT";

/** A saved reminder rule. `atMinutes` is a clock time on the day, used for things that only have a date. */
export type ReminderRule = { id: string; type: RemindType; targetId: string; leadMinutes: number; atMinutes: number | null };

/** What the person set in a dialog: which leads, and the clock time for items that only have a date. */
export type ReminderSetting = { leads: number[]; atMinutes: number | null };

/** Something a reminder can point at, flattened from a task, event, bill, subscription or habit. */
export type RemindTarget = {
  type: RemindType;
  id: string;
  title: string;
  /** The day it happens, YYYY-MM-DD. */
  ymd: string;
  /** Minutes after midnight, or null for an item that only has a date. */
  minutes: number | null;
  /** Finished items (done task, paid bill, habit done today) stop reminding. */
  done?: boolean;
  url?: string | null;
  /** Shown under the headline, for example "₱9,000.00 · Housing". */
  detail?: string;
};

export type ReminderAck = { reminderId: string; occurrenceOn: string; read: boolean; dismissed: boolean; snoozedUntil: number | null };

export type ReminderItem = {
  key: string;
  ruleId: string;
  target: RemindTarget;
  rule: ReminderRule;
  /** When it fires, or when it fires again after a snooze. Wall-clock minutes. */
  fireAt: number;
  state: "now" | "soon";
  unread: boolean;
  headline: string;
};

export const DEFAULT_AT = 9 * 60;
export const TIMED_LEADS = [
  { minutes: 0, label: "At the time" },
  { minutes: 10, label: "10 min before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 1440, label: "1 day before" },
] as const;
/** A habit repeats every day, so a reminder can only be set within the habit's own day. */
export const HABIT_LEADS = TIMED_LEADS.filter((l) => l.minutes <= 60);
export const DATED_LEADS = [
  { minutes: 0, label: "On the day" },
  { minutes: 1440, label: "1 day before" },
  { minutes: 2880, label: "2 days before" },
  { minutes: 10080, label: "1 week before" },
] as const;

/** How far ahead "Coming up" looks, and how long a missed reminder stays on the list. */
export const SOON_WINDOW = 36 * 60;
export const STALE_AFTER = 48 * 60;
export const SNOOZE_MINUTES = 60;

/** Wall-clock minutes since 1970 for a calendar day and a clock time. Both sides of every comparison use the person's own clock. */
export function wallMinutes(ymd: string, minutes: number): number {
  return Math.round(toDbDate(ymd).getTime() / 60_000) + minutes;
}

export function wallParts(wall: number): { ymd: string; minutes: number } {
  const day = Math.floor(wall / 1440);
  return { ymd: new Date(day * 86_400_000).toISOString().slice(0, 10), minutes: wall - day * 1440 };
}

/** The moment a rule fires for a target, as wall-clock minutes. */
export function fireAt(rule: Pick<ReminderRule, "leadMinutes" | "atMinutes">, target: Pick<RemindTarget, "ymd" | "minutes">): number {
  const clock = rule.atMinutes ?? target.minutes ?? DEFAULT_AT;
  return wallMinutes(target.ymd, clock) - rule.leadMinutes;
}

export function rulesToSetting(rules: Pick<ReminderRule, "leadMinutes" | "atMinutes">[]): ReminderSetting {
  const leads = [...new Set(rules.map((r) => r.leadMinutes))].sort((a, b) => a - b);
  return { leads, atMinutes: rules.find((r) => r.atMinutes != null)?.atMinutes ?? null };
}

/** The rules to store. Items that only have a date always carry a clock time; timed items never do. */
export function settingToRules(setting: ReminderSetting, dated: boolean): { leadMinutes: number; atMinutes: number | null }[] {
  const at = dated ? (setting.atMinutes ?? DEFAULT_AT) : null;
  return [...new Set(setting.leads)].sort((a, b) => a - b).map((leadMinutes) => ({ leadMinutes, atMinutes: at }));
}

const dayWord = (delta: number, weekday: string) => (delta === 0 ? "today" : delta === 1 ? "tomorrow" : delta < 7 ? `on ${weekday}` : `in ${delta} days`);

export function dayLabel(ymd: string): string {
  return toDbDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

/** "Design review starts in 15 minutes", "Rent is due tomorrow". */
export function headline(t: RemindTarget, now: number): string {
  const { ymd: today } = wallParts(now);
  const delta = diffDays(t.ymd, today);
  const weekday = toDbDate(t.ymd).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  const when = dayWord(delta, weekday);
  if (t.type === "EVENT" && t.minutes != null) {
    const left = wallMinutes(t.ymd, t.minutes) - now;
    if (left === 0) return `${t.title} starts now`;
    if (left > 0 && left < 60) return `${t.title} starts in ${left === 1 ? "1 minute" : left + " minutes"}`;
    return delta === 0 ? `${t.title} starts at ${fmt(t.minutes)}` : `${t.title} is ${when} at ${fmt(t.minutes)}`;
  }
  if (t.type === "HABIT") return t.minutes != null && delta === 0 ? `Time for ${t.title} (${fmt(t.minutes)})` : `Time for ${t.title}`;
  if (t.type === "SUBSCRIPTION") return `${t.title} renews ${when}`;
  if (t.type === "BILL") return `${t.title} is due ${when}`;
  return t.minutes != null ? `${t.title} ${delta === 0 ? "at" : when + " at"} ${fmt(t.minutes)}` : `${t.title} is due ${when}`;
}

/**
 * Every reminder worth showing right now: ones that have fired and not been dismissed, plus the ones coming up soon.
 * Pure, so the rules for snoozing and expiry are tested without a browser.
 */
export function dueReminders(rules: ReminderRule[], targets: RemindTarget[], acks: ReminderAck[], now: number): ReminderItem[] {
  // A repeating event has one target per occurrence, all sharing an id.
  const byTarget = new Map<string, RemindTarget[]>();
  for (const t of targets) byTarget.set(t.type + ":" + t.id, [...(byTarget.get(t.type + ":" + t.id) ?? []), t]);
  const ackBy = new Map(acks.map((a) => [a.reminderId + "|" + a.occurrenceOn, a]));
  const items: ReminderItem[] = [];
  for (const rule of rules) {
    for (const target of byTarget.get(rule.type + ":" + rule.targetId) ?? []) {
      if (target.done) continue;
      const ack = ackBy.get(rule.id + "|" + target.ymd);
      if (ack?.dismissed) continue;
      const fire = fireAt(rule, target);
      const effective = ack?.snoozedUntil != null && ack.snoozedUntil > fire ? ack.snoozedUntil : fire;
      // A start time has passed, so "starts in 15 minutes" would be stale. A habit's day is over at midnight.
      if (target.type === "EVENT" && target.minutes != null) {
        const start = wallMinutes(target.ymd, target.minutes);
        if (now > start || effective > start) continue;
      }
      if (target.type === "HABIT" && (now >= wallMinutes(addDays(target.ymd, 1), 0) || fire < wallMinutes(target.ymd, 0))) continue;
      const key = `${rule.id}|${target.ymd}`;
      const base = { key, ruleId: rule.id, rule, target, fireAt: effective, headline: headline(target, now) };
      if (effective > now) {
        if (effective - now <= SOON_WINDOW) items.push({ ...base, state: "soon", unread: false });
      } else if (now - effective <= STALE_AFTER) {
        items.push({ ...base, state: "now", unread: !ack?.read });
      }
    }
  }
  return items.sort((a, b) => (a.state === b.state ? a.fireAt - b.fireAt : a.state === "now" ? -1 : 1));
}

/** "15 min before", "At 3:15 PM", "Tomorrow 9:00 AM": how a rule reads next to its item. */
export function leadLabel(rule: Pick<ReminderRule, "leadMinutes" | "atMinutes">, target: Pick<RemindTarget, "ymd" | "minutes">): string {
  const { leadMinutes: lead } = rule;
  if (lead === 0) return rule.atMinutes == null && target.minutes != null ? `At ${fmt(target.minutes)}` : `On the day, ${fmt(rule.atMinutes ?? DEFAULT_AT)}`;
  if (lead < 60) return `${lead} min before`;
  if (lead < 1440) return `${lead / 60} hour${lead === 60 ? "" : "s"} before`;
  const days = lead / 1440;
  return days === 7 ? "1 week before" : `${days} day${days === 1 ? "" : "s"} before`;
}

/** The exact moments a setting will fire, for the dialog preview: "Fri Dec 11, 9:00 AM". */
export function previewTimes(setting: ReminderSetting, target: Pick<RemindTarget, "ymd" | "minutes">): string[] {
  const dated = target.minutes == null;
  return settingToRules(setting, dated)
    .map((r) => fireAt(r, target))
    .sort((a, b) => a - b)
    .map((wall) => {
      const { ymd, minutes } = wallParts(wall);
      return `${dayLabel(ymd)}, ${fmt(minutes)}`;
    });
}

/** The lead choices offered for an item, depending on whether it has a time of its own. */
export const leadOptions = (dated: boolean, type?: RemindType): readonly { minutes: number; label: string }[] => (dated ? DATED_LEADS : type === "HABIT" ? HABIT_LEADS : TIMED_LEADS);

/** Drops leads the item cannot use (for example "10 min before" on an item that only has a date). */
export function normalizeSetting(setting: ReminderSetting, dated: boolean, type?: RemindType): ReminderSetting {
  const allowed = new Set(leadOptions(dated, type).map((o) => o.minutes));
  return { leads: [...new Set(setting.leads)].filter((l) => allowed.has(l)).sort((a, b) => a - b), atMinutes: dated ? (setting.atMinutes ?? DEFAULT_AT) : null };
}

/** Where a snooze should wake. A reminder that has not fired yet moves an hour past its own time, never earlier. */
export const snoozeUntil = (fireAtWall: number, now: number): number => Math.max(fireAtWall, now) + SNOOZE_MINUTES;
