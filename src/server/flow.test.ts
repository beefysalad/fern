import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { deleteFlow, discardFlow, finishFlow, getFlowSummary, logFlow, pauseFlow, resumeFlow, skipBreak, startFlow, taskFocus, updateFlowPresets, updateFlowSettings } from "./flow";

const MIN = 60_000;
const NOW = new Date("2026-12-08T18:00:00.000Z"); // 10:00 AM on Dec 8 in Los Angeles
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MIN);
async function person(timeZone = "America/Los_Angeles") {
  const user = await makeUser();
  await testDb.preference.create({ data: { userId: user.id, timeZone } });
  return user.id;
}

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("flow (server)", () => {
  it("pauses and resumes, counting the paused time", async () => {
    const u = await person();
    await startFlow(u, { label: "Report" }, NOW);
    await pauseFlow(u, later(5));
    await resumeFlow(u, later(8));
    const { active } = await getFlowSummary(u, later(9));
    expect(active).toMatchObject({ label: "Report", pausedAt: null, pausedMs: 3 * MIN, focusMinutes: 25, breakMinutes: 5 });
  });

  it("refuses a second session while one is open", async () => {
    const u = await person();
    await startFlow(u, {}, NOW);
    await expect(startFlow(u, {}, later(1))).rejects.toThrow(/already running/i);
    expect(await testDb.flowSession.count()).toBe(1);
  });

  it("completes a session whose time ran out, at its real end", async () => {
    const u = await person();
    await startFlow(u, {}, NOW);
    const s = await getFlowSummary(u, later(40));
    expect(s.active).toBeNull();
    expect(s.todaySessions).toHaveLength(1);
    expect(s.todayMinutes).toBe(25);
    expect(s.todaySessions[0].endedAt).toBe(later(25).toISOString());
    expect(s.breakEndsAt).toBeNull(); // the 5-minute break ended at +30
    expect((await getFlowSummary(u, later(27))).breakEndsAt).toBe(later(30).toISOString());
  });

  it("never completes a paused session by itself", async () => {
    const u = await person();
    await startFlow(u, {}, NOW);
    await pauseFlow(u, later(5));
    const s = await getFlowSummary(u, later(300));
    expect(s.active?.pausedAt).toBe(later(5).toISOString());
    expect(s.todayMinutes).toBe(0);
  });

  it("finishing early keeps whole minutes, and drops a session under a minute", async () => {
    const u = await person();
    await startFlow(u, {}, NOW);
    await finishFlow(u, new Date(later(10).getTime() + 30_000));
    expect((await getFlowSummary(u, later(11))).todaySessions[0]).toMatchObject({ minutes: 10 });
    await startFlow(u, {}, later(20));
    await finishFlow(u, new Date(later(20).getTime() + 30_000));
    expect(await testDb.flowSession.count()).toBe(1);
  });

  it("ends only the session the person saw, not a newer one from another device", async () => {
    const u = await person();
    const seen = await startFlow(u, {}, NOW);
    await finishFlow(u, later(5));
    const newer = await startFlow(u, {}, later(6));
    await finishFlow(u, later(6), { only: seen.id });
    await discardFlow(u, later(7), seen.id);
    expect((await getFlowSummary(u, later(8))).active?.id).toBe(newer.id);
    await finishFlow(u, later(16), { only: newer.id });
    expect((await getFlowSummary(u, later(17))).active).toBeNull();
    expect(await testDb.flowSession.count()).toBe(2);
  });

  it("discards the open session and skips the break", async () => {
    const u = await person();
    await startFlow(u, {}, NOW);
    await discardFlow(u);
    expect(await testDb.flowSession.count()).toBe(0);
    await startFlow(u, {}, NOW);
    await finishFlow(u, later(10));
    expect((await getFlowSummary(u, later(11))).breakEndsAt).toBe(later(15).toISOString());
    await skipBreak(u);
    expect((await getFlowSummary(u, later(11))).breakEndsAt).toBeNull();
  });

  it("a task brings its list, and another person's task is refused", async () => {
    const u = await person();
    const list = await testDb.list.create({ data: { userId: u, name: "Work", color: "#2383e2" } });
    const task = await testDb.task.create({ data: { userId: u, title: "Write", listId: list.id } });
    const started = await startFlow(u, { taskId: task.id }, NOW);
    expect(started).toMatchObject({ taskId: task.id, listId: list.id });
    expect((await getFlowSummary(u, NOW)).lists).toEqual([{ id: list.id, name: "Work", color: "#2383e2" }]);
    const other = await person();
    await discardFlow(u);
    await expect(startFlow(other, { taskId: task.id }, NOW)).rejects.toThrow(/not found/i);
  });

  it("names a session after its task unless a label was given", async () => {
    const u = await person();
    const task = await testDb.task.create({ data: { userId: u, title: "Review Q1 roadmap" } });
    expect(await startFlow(u, { taskId: task.id }, NOW)).toMatchObject({ label: "Review Q1 roadmap" });
    await discardFlow(u);
    expect(await startFlow(u, { taskId: task.id, label: "Just the intro" }, NOW)).toMatchObject({ label: "Just the intro" });
  });

  it("sums finished sessions per task, ignoring open ones, other people and sessions with no task", async () => {
    const u = await person(), other = await person();
    const a = await testDb.task.create({ data: { userId: u, title: "A" } });
    const b = await testDb.task.create({ data: { userId: u, title: "B" } });
    const done = (userId: string, taskId: string | null, minutes: number, at = NOW) =>
      testDb.flowSession.create({ data: { userId, taskId, focusMinutes: 25, breakMinutes: 5, startedAt: at, endedAt: new Date(at.getTime() + minutes * MIN), minutes } });
    await done(u, a.id, 25);
    await done(u, a.id, 50, later(60));
    await done(u, null, 25, later(120));
    await testDb.flowSession.create({ data: { userId: u, taskId: a.id, focusMinutes: 25, breakMinutes: 5, startedAt: later(200) } });
    await done(other, a.id, 25, later(300));
    expect(await taskFocus(u, [a.id, b.id])).toEqual([{ taskId: a.id, sessions: 2, minutes: 75 }]);
    expect(await taskFocus(u, [])).toEqual([]);
  });

  it("with no list of tasks, returns every task that has sessions, however many tasks there are", async () => {
    const u = await person();
    const tasks = await Promise.all(Array.from({ length: 3 }, (_, i) => testDb.task.create({ data: { userId: u, title: `T${i}` } })));
    for (const [i, t] of tasks.entries()) {
      await testDb.flowSession.create({ data: { userId: u, taskId: t.id, focusMinutes: 25, breakMinutes: 5, startedAt: later(i * 60), endedAt: later(i * 60 + 25), minutes: 25 } });
    }
    const all = await taskFocus(u);
    expect(all.map((r) => r.taskId).sort()).toEqual(tasks.map((t) => t.id).sort());
    expect(all.every((r) => r.sessions === 1 && r.minutes === 25)).toBe(true);
  });

  it("counts only sessions that started on or after `since`", async () => {
    const u = await person();
    const a = await testDb.task.create({ data: { userId: u, title: "A" } });
    const done = (at: Date, minutes: number) =>
      testDb.flowSession.create({ data: { userId: u, taskId: a.id, focusMinutes: 25, breakMinutes: 5, startedAt: at, endedAt: new Date(at.getTime() + minutes * MIN), minutes } });
    await done(later(-60 * 24 * 3), 25);
    await done(later(10), 50);
    expect(await taskFocus(u, [a.id], later(-60))).toEqual([{ taskId: a.id, sessions: 1, minutes: 50 }]);
    expect(await taskFocus(u, [a.id])).toEqual([{ taskId: a.id, sessions: 2, minutes: 75 }]);
  });

  it("starts from a Block time event, and only a FOCUS one", async () => {
    const u = await person();
    const task = await testDb.task.create({ data: { userId: u, title: "Write" } });
    const focus = await testDb.event.create({ data: { userId: u, title: "Focus: Write", startsAt: NOW, endsAt: later(30), kind: "FOCUS", taskId: task.id } });
    const meeting = await testDb.event.create({ data: { userId: u, title: "Standup", startsAt: NOW, endsAt: later(30), kind: "MEETING" } });
    await expect(startFlow(u, { eventId: meeting.id }, NOW)).rejects.toThrow(/not found/i);
    expect(await startFlow(u, { eventId: focus.id }, NOW)).toMatchObject({ eventId: focus.id, taskId: task.id, label: "Focus: Write" });
  });

  it("logs a past session, but not one in the future or overlapping another", async () => {
    const u = await person();
    await startFlow(u, {}, later(-10));
    await expect(logFlow(u, { startedAt: later(5), minutes: 25 }, NOW)).rejects.toThrow(/future/i);
    await expect(logFlow(u, { startedAt: later(-30), minutes: 25 }, NOW)).rejects.toThrow(/overlap/i);
    const logged = await logFlow(u, { startedAt: later(-90), minutes: 50, label: "Reading" }, NOW);
    expect(logged).toMatchObject({ source: "MANUAL", minutes: 50, endedAt: later(-40).toISOString() });
    await expect(logFlow(u, { startedAt: later(-60), minutes: 10 }, NOW)).rejects.toThrow(/overlap/i);
  });

  it("deletes only the person's own sessions", async () => {
    const u = await person();
    const logged = await logFlow(u, { startedAt: later(-90), minutes: 25 }, NOW);
    const other = await person();
    await deleteFlow(other, logged.id);
    expect(await testDb.flowSession.count()).toBe(1);
    await deleteFlow(u, logged.id);
    expect(await testDb.flowSession.count()).toBe(0);
  });

  it("changes presets only between sessions, within bounds", async () => {
    const u = await person();
    await updateFlowSettings(u, { focusMinutes: 50, breakMinutes: 10, dailyGoal: 6 });
    expect((await getFlowSummary(u, NOW)).prefs).toMatchObject({ focusMinutes: 50, breakMinutes: 10, dailyGoal: 6 });
    await expect(updateFlowSettings(u, { focusMinutes: 50, breakMinutes: 10, dailyGoal: 13 })).rejects.toThrow();
    await startFlow(u, {}, NOW);
    await expect(updateFlowSettings(u, { focusMinutes: 25, breakMinutes: 5, dailyGoal: 4 })).rejects.toThrow(/finish the running session/i);
  });

  it("lists today's Block time that hasn't ended", async () => {
    const u = await person();
    await testDb.event.create({ data: { userId: u, title: "Focus: past", startsAt: later(-90), endsAt: later(-60), kind: "FOCUS" } });
    await testDb.event.create({ data: { userId: u, title: "Focus: next", startsAt: later(60), endsAt: later(90), kind: "FOCUS" } });
    await testDb.event.create({ data: { userId: u, title: "Lunch", startsAt: later(120), endsAt: later(150), kind: "PERSONAL" } });
    expect((await getFlowSummary(u, NOW)).planned.map((p) => p.title)).toEqual(["Focus: next"]);
  });

  it("discarding a session whose time already ran out keeps it as a finished session", async () => {
    const u = await person();
    await startFlow(u, {}, later(-30));
    await discardFlow(u, NOW);
    expect(await testDb.flowSession.count()).toBe(1);
    expect((await getFlowSummary(u, NOW)).todayMinutes).toBe(25);
  });

  it("keeps the break after a timer session when a past session is logged during it", async () => {
    const u = await person();
    await startFlow(u, {}, later(-40)); // ends at -15, break until -10
    await logFlow(u, { startedAt: later(-14), minutes: 1 }, later(-12));
    expect((await getFlowSummary(u, later(-12))).breakEndsAt).toBe(later(-10).toISOString());
  });

  it("lets only one of two identical logs at the same time through", async () => {
    const u = await person();
    const input = { startedAt: later(-90), minutes: 25 };
    const results = await Promise.allSettled([logFlow(u, input, NOW), logFlow(u, input, NOW)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await testDb.flowSession.count()).toBe(1);
  });

  it("closes a session left paused for over 12 hours at the moment it was paused", async () => {
    const u = await person();
    await startFlow(u, {}, NOW);
    await pauseFlow(u, later(5));
    const s = await getFlowSummary(u, later(13 * 60));
    expect(s.active).toBeNull();
    expect(s.todaySessions[0]).toMatchObject({ minutes: 5, endedAt: later(5).toISOString() });
  });

  it("saves Flow settings for a person whose preferences row is missing", async () => {
    const user = await makeUser();
    await updateFlowSettings(user.id, { focusMinutes: 50, breakMinutes: 10, dailyGoal: 6 });
    expect(await testDb.preference.findUnique({ where: { userId: user.id } })).toMatchObject({ flowFocusMinutes: 50 });
  });
});

describe("saved presets (server)", () => {
  it("starts empty and keeps the list in order", async () => {
    const u = await person();
    expect((await getFlowSummary(u, NOW)).prefs.presets).toEqual([]);
    await updateFlowPresets(u, [{ focus: 40, break: 8 }, { focus: 90, break: 15 }]);
    expect((await getFlowSummary(u, NOW)).prefs.presets).toEqual([{ focus: 40, break: 8 }, { focus: 90, break: 15 }]);
  });

  it("replaces the whole list, so removing one is saving the rest", async () => {
    const u = await person();
    await updateFlowPresets(u, [{ focus: 40, break: 8 }, { focus: 90, break: 15 }]);
    await updateFlowPresets(u, [{ focus: 90, break: 15 }]);
    expect((await getFlowSummary(u, NOW)).prefs.presets).toEqual([{ focus: 90, break: 15 }]);
    await updateFlowPresets(u, []);
    expect((await getFlowSummary(u, NOW)).prefs.presets).toEqual([]);
  });

  it.each([
    ["a focus under a minute", [{ focus: 0, break: 5 }]],
    ["a focus past three hours", [{ focus: 181, break: 5 }]],
    ["a break past an hour", [{ focus: 25, break: 61 }]],
    ["a fractional length", [{ focus: 25.5, break: 5 }]],
    ["a built-in length", [{ focus: 25, break: 5 }]],
    ["the same length twice", [{ focus: 40, break: 8 }, { focus: 40, break: 8 }]],
    ["more than six", Array.from({ length: 7 }, (_, i) => ({ focus: 30 + i, break: 5 }))],
    ["extra fields", [{ focus: 40, break: 8, name: "x" }]],
    ["something that is not a list", { focus: 40, break: 8 }],
  ])("rejects %s and keeps what was saved", async (_label, bad) => {
    const u = await person();
    await updateFlowPresets(u, [{ focus: 45, break: 9 }]);
    await expect(updateFlowPresets(u, bad)).rejects.toThrow();
    expect((await getFlowSummary(u, NOW)).prefs.presets).toEqual([{ focus: 45, break: 9 }]);
  });

  it("works while a session runs, and leaves that session alone", async () => {
    const u = await person();
    await startFlow(u, { label: "Report" }, NOW);
    await updateFlowPresets(u, [{ focus: 40, break: 8 }]);
    const s = await getFlowSummary(u, later(1));
    expect(s.active).toMatchObject({ label: "Report", focusMinutes: 25 });
    expect(s.prefs.presets).toEqual([{ focus: 40, break: 8 }]);
  });

  it("never touches another person's presets", async () => {
    const a = await person();
    const b = await person();
    await updateFlowPresets(a, [{ focus: 40, break: 8 }]);
    expect((await getFlowSummary(b, NOW)).prefs.presets).toEqual([]);
  });

  it("reads a damaged stored list as the valid entries only", async () => {
    const u = await person();
    await testDb.$executeRaw`UPDATE "Preference" SET "flowPresets" = '[{"focus":40,"break":8},{"focus":-3,"break":1},"x"]'::jsonb WHERE "userId" = ${u}`;
    expect((await getFlowSummary(u, NOW)).prefs.presets).toEqual([{ focus: 40, break: 8 }]);
  });
});

describe("flow pause and resume without discarding (server)", () => {
  const MSG = "A paused Flow session is waiting. Open Fern to clear it.";
  async function stalePaused() {
    const u = await person();
    await testDb.flowSession.create({ data: { userId: u, focusMinutes: 25, breakMinutes: 5, startedAt: new Date(NOW.getTime() - 13 * 3_600_000 - 30_000), pausedAt: new Date(NOW.getTime() - 13 * 3_600_000) } });
    return u;
  }
  it("pauseFlow with refuseDiscard throws and keeps a stale-paused session under a minute", async () => {
    const u = await stalePaused();
    await expect(pauseFlow(u, NOW, { refuseDiscard: true })).rejects.toThrow(MSG);
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(1);
  });
  it("resumeFlow with refuseDiscard throws and keeps a stale-paused session under a minute", async () => {
    const u = await stalePaused();
    await expect(resumeFlow(u, NOW, { refuseDiscard: true })).rejects.toThrow(MSG);
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(1);
  });
  it("without the option they behave as before", async () => {
    const u = await stalePaused();
    await pauseFlow(u, NOW);
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(0);
    const v = await stalePaused();
    await resumeFlow(v, NOW);
    expect(await testDb.flowSession.count({ where: { userId: v } })).toBe(0);
  });
});
