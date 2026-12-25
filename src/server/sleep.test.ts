import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { toDbDate } from "@/lib/fern/dates";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { deleteNight, getSleepSummary, noteBedtime, noteFirstBedtime, recordSignal, removeBedtime, saveNight, updateSleepSettings } from "./sleep";

const NOW = new Date("2026-12-08T15:00:00.000Z"); // 7:00 AM on Dec 8 in Los Angeles
const today = "2026-12-08";
async function person(timeZone = "America/Los_Angeles") {
  const user = await makeUser();
  await testDb.preference.create({ data: { userId: user.id, timeZone } });
  return user.id;
}
const nightInput = (asleep: string, awake: string, wakeOn = today) => ({ wakeOn, asleepAt: new Date(asleep), awakeAt: new Date(awake), source: "GUESS_CONFIRMED" as const });

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("sleep (server)", () => {
  it("saving the same night twice keeps one row with the later times", async () => {
    const u = await person();
    await saveNight(u, nightInput("2026-12-08T06:30:00Z", "2026-12-08T14:30:00Z"));
    const saved = await saveNight(u, nightInput("2026-12-08T07:00:00Z", "2026-12-08T14:45:00Z"));
    const rows = await testDb.sleepNight.findMany({ where: { userId: u } });
    expect(rows).toHaveLength(1);
    expect(rows[0].asleepAt.toISOString()).toBe("2026-12-08T07:00:00.000Z");
    expect(saved).toMatchObject({ wakeOn: today, minutes: 465 });
  });

  it("refuses nights that end first, run over 16 hours, end in the future or sit on the wrong day", async () => {
    const u = await person();
    await expect(saveNight(u, nightInput("2026-12-08T14:00:00Z", "2026-12-08T14:00:00Z"))).rejects.toThrow(/awake/i);
    await expect(saveNight(u, nightInput("2026-12-07T20:00:00Z", "2026-12-08T12:01:00Z"))).rejects.toThrow(/16 hours/i);
    await expect(saveNight(u, nightInput("2026-12-08T07:00:00Z", "2026-12-08T15:06:00Z"))).rejects.toThrow(/future/i);
    await expect(saveNight(u, nightInput("2026-12-08T06:30:00Z", "2026-12-08T14:30:00Z", "2026-12-07"))).rejects.toThrow(/day/i);
    expect(await testDb.sleepNight.count()).toBe(0);
  });

  it("user A cannot delete user B's night", async () => {
    const a = await person(), b = await person();
    const night = await saveNight(b, nightInput("2026-12-08T06:30:00Z", "2026-12-08T14:30:00Z"));
    await deleteNight(a, night.id);
    expect(await testDb.sleepNight.count()).toBe(1);
    await deleteNight(b, night.id);
    expect(await testDb.sleepNight.count()).toBe(0);
  });

  it("keeps activity only between 6 PM and noon, at most once every 10 minutes", async () => {
    const u = await person();
    expect(await recordSignal(u, "ACTIVE")).toBe(true);
    vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
    expect(await recordSignal(u, "ACTIVE")).toBe(false);
    vi.setSystemTime(new Date("2026-12-08T22:00:00Z")); // 2 PM
    expect(await recordSignal(u, "ACTIVE")).toBe(false);
    expect(await recordSignal(u, "BED_TAP")).toBe(true);
    expect(await testDb.sleepSignal.count({ where: { userId: u } })).toBe(2);
  });

  it("forgets signals older than 30 days", async () => {
    const u = await person();
    await testDb.sleepSignal.create({ data: { userId: u, kind: "ACTIVE", at: new Date(NOW.getTime() - 31 * 86_400_000) } });
    await recordSignal(u, "ACTIVE");
    expect(await testDb.sleepSignal.count({ where: { userId: u } })).toBe(1);
  });

  it("guesses last night from the bed tap and this morning's first use, until the night is saved", async () => {
    const u = await person();
    await testDb.sleepSignal.createMany({ data: [
      { userId: u, kind: "BED_TAP", at: new Date("2026-12-08T06:10:00Z") }, // 10:10 PM on Dec 7
      { userId: u, kind: "ACTIVE", at: new Date("2026-12-08T14:58:00Z") }, // 6:58 AM
    ] });
    const before = await getSleepSummary(u);
    expect(before.lastNight).toBeNull();
    expect(before.guess).toMatchObject({ asleepAt: "2026-12-08T06:30:00.000Z", awakeAt: "2026-12-08T14:58:00.000Z", bedSource: "tap", wakeSource: "activity" });
    await saveNight(u, nightInput(before.guess!.asleepAt, before.guess!.awakeAt));
    const after = await getSleepSummary(u);
    expect(after.guess).toBeNull();
    expect(after.lastNight).toMatchObject({ minutes: 508 });
    expect(after.debt).toBe(0);
    expect(after.target).toEqual({ bedMinutes: 1380, payback: 0 });
  });

  it("lists only the last 14 wake days, oldest first, and owes what they fell short", async () => {
    const u = await person();
    for (const [wakeOn, hours] of [["2026-11-24", 5], ["2026-11-25", 7], ["2026-12-07", 6]] as const) {
      const awakeAt = new Date(toDbDate(wakeOn).getTime() + 15 * 3_600_000);
      await testDb.sleepNight.create({ data: { userId: u, wakeOn: toDbDate(wakeOn), awakeAt, asleepAt: new Date(awakeAt.getTime() - hours * 3_600_000) } });
    }
    const s = await getSleepSummary(u);
    expect(s.nights.map((n) => n.wakeOn)).toEqual(["2026-11-25", "2026-12-07"]);
    expect(s.debt).toBe(180);
    expect(s.target).toEqual({ bedMinutes: 1335, payback: 45 });
  });

  it("works out today in the person's own zone", async () => {
    const u = await person("Pacific/Auckland");
    const s = await getSleepSummary(u); // 15:00 UTC is already 4 AM on Dec 9 in Auckland
    expect(s.today).toBe("2026-12-09");
  });

  it("saves settings within range and refuses the rest", async () => {
    const u = await person();
    await expect(updateSleepSettings(u, { needMinutes: 900, wakeMinutes: 420, reminder: true })).rejects.toThrow();
    await updateSleepSettings(u, { needMinutes: 450, wakeMinutes: 390, reminder: false });
    expect((await getSleepSummary(u)).prefs).toMatchObject({ needMinutes: 450, wakeMinutes: 390, reminder: false });
  });

  it("still counts a late-evening Going to bed tap just after midnight, and not by morning", async () => {
    const u = await person();
    vi.setSystemTime(new Date("2026-12-09T07:50:00Z")); // 11:50 PM on Dec 8
    await recordSignal(u, "BED_TAP");
    expect((await getSleepSummary(u)).bedTappedTonight).toBe(true);
    vi.setSystemTime(new Date("2026-12-09T08:10:00Z")); // 12:10 AM on Dec 9
    expect((await getSleepSummary(u)).bedTappedTonight).toBe(true);
    vi.setSystemTime(new Date("2026-12-09T15:00:00Z")); // 7:00 AM on Dec 9
    expect((await getSleepSummary(u)).bedTappedTonight).toBe(false);
  });

  it("says since when someone is in bed, until noon or until the night is logged", async () => {
    const u = await person();
    const since = async (at: string) => { vi.setSystemTime(new Date(at)); return (await getSleepSummary(u)).inBedSince; };
    vi.setSystemTime(new Date("2026-12-08T22:00:00Z")); // 2 PM on Dec 8: a nap
    await noteBedtime(u);
    expect(await since("2026-12-08T22:05:00Z")).toBeNull();
    const at = "2026-12-09T07:00:00.000Z"; // 11 PM
    vi.setSystemTime(new Date(at));
    await noteBedtime(u);
    expect(await since("2026-12-09T07:01:00Z")).toBe(at);
    expect(await since("2026-12-09T13:00:00Z")).toBe(at); // 5 AM
    expect(await since("2026-12-09T19:59:00Z")).toBe(at); // 11:59 AM
    expect(await since("2026-12-09T20:00:00Z")).toBeNull(); // noon
    expect(await since("2026-12-10T07:00:00Z")).toBeNull(); // the next evening
    vi.setSystemTime(new Date("2026-12-09T15:30:00Z"));
    await saveNight(u, { wakeOn: "2026-12-09", asleepAt: new Date("2026-12-09T07:15:00Z"), awakeAt: new Date("2026-12-09T15:00:00Z"), source: "MANUAL" });
    expect((await getSleepSummary(u)).inBedSince).toBeNull();
  });

  it("takes back one bedtime, and leaves the earlier one to count", async () => {
    const u = await person();
    vi.setSystemTime(new Date("2026-12-09T05:00:00Z")); // 9 PM on Dec 8
    await noteBedtime(u);
    vi.setSystemTime(new Date("2026-12-09T07:00:00Z")); // 11 PM
    const later = await noteBedtime(u);
    await removeBedtime(u, later);
    const left = await testDb.sleepSignal.findMany({ where: { userId: u } });
    expect(left.map((s) => s.at.toISOString())).toEqual(["2026-12-09T05:00:00.000Z"]);
    expect((await getSleepSummary(u)).bedTappedTonight).toBe(true);
    await removeBedtime(u, left[0].id);
    await removeBedtime(u, left[0].id);
    expect((await getSleepSummary(u)).bedTappedTonight).toBe(false);
  });

  it("keeps the first bedtime of the night when the bed is used again, also after 4 AM and from two tabs", async () => {
    const u = await person(), other = await person();
    const go = (who: string, at: string) => { vi.setSystemTime(new Date(at)); return noteFirstBedtime(who); };
    const both = await Promise.all([go(u, "2026-12-09T07:00:00Z"), noteFirstBedtime(u)]); // 11 PM on Dec 8
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await noteFirstBedtime(u, new Date("2026-12-09T06:59:00Z"))).toBeNull(); // an earlier moment that arrives later
    expect(await go(u, "2026-12-09T13:00:00Z")).toBeNull(); // 5 AM
    expect(await go(other, "2026-12-08T22:00:00Z")).toBeNull(); // 2 PM: a nap
    expect(await go(other, "2026-12-09T13:00:00Z")).not.toBeNull();
    expect(await testDb.sleepSignal.count({ where: { userId: u } })).toBe(1);
    expect(await go(u, "2026-12-10T07:00:00Z")).not.toBeNull(); // the next night
    await removeBedtime(u, both.find(Boolean)!);
  });

  it("never takes back someone else's bedtime, or a moment Fern was in use", async () => {
    const a = await person(), b = await person();
    const bed = await noteBedtime(b);
    await removeBedtime(a, bed);
    await recordSignal(a, "ACTIVE");
    const active = await testDb.sleepSignal.findFirstOrThrow({ where: { userId: a } });
    await removeBedtime(a, active.id);
    expect(await testDb.sleepSignal.count()).toBe(2);
  });

  it("refuses a night that overlaps the night after it", async () => {
    const u = await person();
    await saveNight(u, nightInput("2026-12-08T06:00:00Z", "2026-12-08T14:30:00Z"));
    // Dec 7's night ends at 11 PM Dec 7 LA (07:00Z Dec 8), after Dec 8's night began at 06:00Z.
    await expect(saveNight(u, nightInput("2026-12-07T15:00:00Z", "2026-12-08T07:00:00Z", "2026-12-07"))).rejects.toThrow(/overlap/i);
    expect(await testDb.sleepNight.count()).toBe(1);
  });

  it("saves settings for a person whose preferences row is missing", async () => {
    const user = await makeUser();
    await updateSleepSettings(user.id, { needMinutes: 450, wakeMinutes: 390, reminder: false });
    expect(await testDb.preference.findUnique({ where: { userId: user.id } })).toMatchObject({ sleepNeedMinutes: 450 });
  });

  it("lets only one of two overlapping nights saved at the same moment through", async () => {
    const u = await person();
    const results = await Promise.allSettled([
      saveNight(u, nightInput("2026-12-07T15:00:00Z", "2026-12-08T07:00:00Z", "2026-12-07")),
      saveNight(u, nightInput("2026-12-08T06:00:00Z", "2026-12-08T14:30:00Z")),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await testDb.sleepNight.count()).toBe(1);
  });
});
