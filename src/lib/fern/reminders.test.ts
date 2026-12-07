import { describe, expect, it } from "vitest";
import { HABIT_LEADS, normalizeSetting, snoozeUntil, dueReminders, fireAt, headline, leadLabel, previewTimes, rulesToSetting, settingToRules, wallMinutes, wallParts, type ReminderAck, type ReminderRule, type RemindTarget } from "./reminders";

const at = (ymd: string, h: number, m = 0) => wallMinutes(ymd, h * 60 + m);
const rule = (over: Partial<ReminderRule> = {}): ReminderRule => ({ id: "r1", type: "EVENT", targetId: "e1", leadMinutes: 15, atMinutes: null, ...over });
const event = (over: Partial<RemindTarget> = {}): RemindTarget => ({ type: "EVENT", id: "e1", title: "Design review", ymd: "2026-12-10", minutes: 15 * 60 + 15, ...over });
const bill = (over: Partial<RemindTarget> = {}): RemindTarget => ({ type: "BILL", id: "b1", title: "Rent", ymd: "2026-12-12", minutes: null, ...over });

describe("wall clock", () => {
  it("round-trips a day and a time, across month and year ends", () => {
    for (const ymd of ["2026-12-31", "2027-01-01", "2028-02-29"]) expect(wallParts(wallMinutes(ymd, 615))).toEqual({ ymd, minutes: 615 });
  });
});

describe("fireAt", () => {
  it("fires a timed item `lead` minutes before its own time", () => {
    expect(fireAt(rule(), event())).toBe(at("2026-12-10", 15, 0));
  });
  it("fires a dated item at its clock time, minus whole days", () => {
    expect(fireAt({ leadMinutes: 0, atMinutes: 540 }, bill())).toBe(at("2026-12-12", 9));
    expect(fireAt({ leadMinutes: 1440, atMinutes: 540 }, bill())).toBe(at("2026-12-11", 9));
    expect(fireAt({ leadMinutes: 10080, atMinutes: 540 }, bill())).toBe(at("2026-12-05", 9));
  });
  it("falls back to 9:00 for a dated item saved without a clock time", () => {
    expect(fireAt({ leadMinutes: 0, atMinutes: null }, bill())).toBe(at("2026-12-12", 9));
  });
});

describe("settings", () => {
  it("round-trips leads and the clock time, and drops duplicates", () => {
    const rules = settingToRules({ leads: [1440, 0, 0], atMinutes: 600 }, true);
    expect(rules).toEqual([{ leadMinutes: 0, atMinutes: 600 }, { leadMinutes: 1440, atMinutes: 600 }]);
    expect(rulesToSetting(rules)).toEqual({ leads: [0, 1440], atMinutes: 600 });
  });
  it("never stores a clock time for a timed item", () => {
    expect(settingToRules({ leads: [10], atMinutes: 600 }, false)).toEqual([{ leadMinutes: 10, atMinutes: null }]);
    expect(rulesToSetting([])).toEqual({ leads: [], atMinutes: null });
  });
  it("previews the exact moments", () => {
    expect(previewTimes({ leads: [0, 1440], atMinutes: 540 }, bill())).toEqual(["Fri, Dec 11, 9:00 AM", "Sat, Dec 12, 9:00 AM"]);
    expect(previewTimes({ leads: [10], atMinutes: null }, event())).toEqual(["Thu, Dec 10, 3:05 PM"]);
  });
});

describe("dueReminders", () => {
  const now = at("2026-12-10", 15, 5);
  const ack = (over: Partial<ReminderAck> = {}): ReminderAck => ({ reminderId: "r1", occurrenceOn: "2026-12-10", read: false, dismissed: false, snoozedUntil: null, ...over });

  it("shows a fired reminder as unread, and a future one as coming up", () => {
    const [fired] = dueReminders([rule()], [event()], [], now);
    expect(fired).toMatchObject({ state: "now", unread: true, headline: "Design review starts in 10 minutes" });
    const [soon] = dueReminders([rule()], [event()], [], at("2026-12-10", 12));
    expect(soon).toMatchObject({ state: "soon", unread: false });
    expect(dueReminders([rule()], [event({ ymd: "2026-12-20" })], [], now)).toEqual([]);
  });
  it("hides dismissed reminders, keeps read ones as read", () => {
    expect(dueReminders([rule()], [event()], [ack({ dismissed: true })], now)).toEqual([]);
    expect(dueReminders([rule()], [event()], [ack({ read: true })], now)[0].unread).toBe(false);
  });
  it("brings a snoozed reminder back when the snooze ends, unread", () => {
    const r = rule({ id: "r2", type: "BILL", targetId: "b1", leadMinutes: 0, atMinutes: 540 });
    const morning = at("2026-12-12", 10);
    const snoozed = ack({ reminderId: "r2", occurrenceOn: "2026-12-12", read: false, snoozedUntil: morning + 60 });
    expect(dueReminders([r], [bill()], [snoozed], morning)[0]).toMatchObject({ state: "soon", fireAt: morning + 60 });
    expect(dueReminders([r], [bill()], [snoozed], morning + 61)[0]).toMatchObject({ state: "now", unread: true });
  });
  it("hides a snoozed event once it has started", () => {
    expect(dueReminders([rule()], [event()], [ack({ snoozedUntil: now + 60 })], now)).toEqual([]);
  });
  it("drops finished items, missing items and events that already started", () => {
    expect(dueReminders([rule({ type: "BILL", targetId: "b1" })], [bill({ done: true })], [], at("2026-12-12", 10))).toEqual([]);
    expect(dueReminders([rule({ targetId: "gone" })], [event()], [], now)).toEqual([]);
    expect(dueReminders([rule()], [event()], [], at("2026-12-10", 15, 20))).toEqual([]);
  });
  it("lets an overdue bill reminder linger for two days, then stops", () => {
    const r = rule({ id: "r2", type: "BILL", targetId: "b1", leadMinutes: 0, atMinutes: 540 });
    expect(dueReminders([r], [bill()], [], at("2026-12-13", 8))).toHaveLength(1);
    expect(dueReminders([r], [bill()], [], at("2026-12-14", 10))).toEqual([]);
  });
  it("tracks each occurrence of a repeating thing on its own", () => {
    const r = rule({ id: "r3", type: "SUBSCRIPTION", targetId: "s1", leadMinutes: 1440, atMinutes: 540 });
    const sub = (ymd: string): RemindTarget => ({ type: "SUBSCRIPTION", id: "s1", title: "Spotify", ymd, minutes: null });
    const readLastMonth = { reminderId: "r3", occurrenceOn: "2026-11-14", read: true, dismissed: true, snoozedUntil: null };
    expect(dueReminders([r], [sub("2026-12-14")], [readLastMonth], at("2026-12-13", 10))).toHaveLength(1);
  });
  it("reminds on each occurrence of a repeating event, and each can be dismissed alone", () => {
    const days = [event({ ymd: "2026-12-10" }), event({ ymd: "2026-12-11" })];
    const both = dueReminders([rule()], days, [], at("2026-12-10", 14, 50));
    expect(both.map((i) => i.target.ymd)).toEqual(["2026-12-10", "2026-12-11"]);
    const gone = dueReminders([rule()], days, [ack({ dismissed: true })], at("2026-12-10", 14, 50));
    expect(gone.map((i) => i.target.ymd)).toEqual(["2026-12-11"]);
  });
  it("lists fired reminders before upcoming ones, soonest first", () => {
    const a = rule({ id: "a", leadMinutes: 0 }), b = rule({ id: "b", type: "BILL", targetId: "b1", leadMinutes: 1440, atMinutes: 540 });
    const out = dueReminders([a, b], [event({ minutes: 15 * 60 + 5 }), bill({ ymd: "2026-12-11" })], [], now);
    expect(out.map((i) => i.state)).toEqual(["now", "now"]);
    const out2 = dueReminders([a, b], [event({ minutes: 18 * 60 }), bill({ ymd: "2026-12-12" })], [], now);
    expect(out2.map((i) => i.ruleId)).toEqual(["a", "b"]);
  });
});

describe("labels", () => {
  const now = at("2026-12-10", 14, 40);
  it("words each kind of item", () => {
    expect(headline(event(), at("2026-12-10", 13))).toBe("Design review starts at 3:15 PM");
    expect(headline(event(), now)).toBe("Design review starts in 35 minutes");
    expect(headline(bill({ ymd: "2026-12-11" }), now)).toBe("Rent is due tomorrow");
    expect(headline({ type: "SUBSCRIPTION", id: "s", title: "Spotify", ymd: "2026-12-10", minutes: null }, now)).toBe("Spotify renews today");
    expect(headline({ type: "HABIT", id: "h", title: "Read", ymd: "2026-12-10", minutes: 21 * 60 + 30 }, now)).toBe("Time for Read (9:30 PM)");
    expect(headline({ type: "TASK", id: "t", title: "Call mom", ymd: "2026-12-10", minutes: 18 * 60 }, now)).toBe("Call mom at 6:00 PM");
    expect(headline({ type: "TASK", id: "t", title: "Send invoice", ymd: "2026-12-10", minutes: null }, now)).toBe("Send invoice is due today");
  });
  it("describes a rule next to its item", () => {
    expect(leadLabel({ leadMinutes: 15, atMinutes: null }, event())).toBe("15 min before");
    expect(leadLabel({ leadMinutes: 0, atMinutes: null }, event())).toBe("At 3:15 PM");
    expect(leadLabel({ leadMinutes: 1440, atMinutes: 540 }, bill())).toBe("1 day before");
    expect(leadLabel({ leadMinutes: 0, atMinutes: 540 }, bill())).toBe("On the day, 9:00 AM");
    expect(leadLabel({ leadMinutes: 120, atMinutes: null }, event())).toBe("2 hours before");
  });
});

describe("habit reminders", () => {
  const habit = (): RemindTarget => ({ type: "HABIT", id: "h1", title: "Read", ymd: "2026-12-10", minutes: 7 * 60 });
  const hr = (leadMinutes: number): ReminderRule => ({ id: "hr", type: "HABIT", targetId: "h1", leadMinutes, atMinutes: null });
  it("only offers leads that stay inside the habit's own day", () => {
    expect(HABIT_LEADS.map((l) => l.minutes)).toEqual([0, 10, 60]);
    expect(normalizeSetting({ leads: [0, 60, 1440], atMinutes: null }, false, "HABIT").leads).toEqual([0, 60]);
    expect(normalizeSetting({ leads: [1440], atMinutes: null }, false, "TASK").leads).toEqual([1440]);
  });
  it("ignores a lead that would fire before the habit's day starts", () => {
    expect(dueReminders([hr(1440)], [habit()], [], at("2026-12-10", 0, 5))).toEqual([]);
    expect(dueReminders([hr(60)], [habit()], [], at("2026-12-10", 6, 30))).toHaveLength(1);
    const late = { ...habit(), minutes: 30 };
    expect(dueReminders([hr(60)], [late], [], at("2026-12-10", 0, 10))).toEqual([]);
  });
});

describe("snoozeUntil", () => {
  it("snoozes a fired reminder an hour from now, and a future one an hour past its own time", () => {
    expect(snoozeUntil(100, 500)).toBe(560);
    expect(snoozeUntil(900, 500)).toBe(960);
  });
  it("actually moves a coming-up reminder", () => {
    const r = rule({ id: "r2", type: "BILL", targetId: "b1", leadMinutes: 0, atMinutes: 540 });
    const before = at("2026-12-12", 4);
    const [soon] = dueReminders([r], [bill()], [], before);
    const snoozed = { reminderId: "r2", occurrenceOn: "2026-12-12", read: false, dismissed: false, snoozedUntil: snoozeUntil(soon.fireAt, before) };
    expect(dueReminders([r], [bill()], [snoozed], before)[0].fireAt).toBe(at("2026-12-12", 10));
  });
});

describe("headline at the start time", () => {
  it("says now, not 1 minute", () => {
    expect(headline(event(), at("2026-12-10", 15, 15))).toBe("Design review starts now");
    expect(headline(event(), at("2026-12-10", 15, 14))).toBe("Design review starts in 1 minute");
  });
});
