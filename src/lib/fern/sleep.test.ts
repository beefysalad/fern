import { describe, expect, it } from "vitest";
import { addDays, zonedTimeToUtc } from "./dates";
import { bedtimeSpread, chartBar, fmtDuration, guessNight, isBedtime, nightFormError, onTimeStreak, targetBand, sleepDebt, todayRow, windDownAt, sleptMinutes, tonightTarget, weekendDrift, type Night, type SleepPrefs } from "./sleep";

const tz = "America/New_York";
const prefs: SleepPrefs = { needMinutes: 480, wakeMinutes: 420, timeZone: tz };
/** The instant the clock in `zone` reads hh:mm on `ymd`. */
const at = (ymd: string, hh: number, mm = 0, zone = tz) => zonedTimeToUtc(ymd, hh * 60 + mm, zone);
/** A night that woke on `wakeOn`, asleep at bed (on the evening before when bed >= 12) and awake at wake. */
const night = (wakeOn: string, bed: [number, number], wake: [number, number], zone = tz): Night => ({
  wakeOn,
  asleepAt: at(bed[0] >= 12 ? addDays(wakeOn, -1) : wakeOn, bed[0], bed[1], zone),
  awakeAt: at(wakeOn, wake[0], wake[1], zone),
});
const wakeOn = "2026-12-08";
const later = at(wakeOn, 11); // "now": late enough that no guess is clamped
const base = { wakeOn, now: later, prefs, recent: [] as Night[], bedTaps: [] as Date[], active: [] as Date[] };

describe("sleep", () => {
  describe("guessNight", () => {
    it("takes bedtime from a Going to bed tap, plus time to fall asleep", () => {
      const g = guessNight({ ...base, bedTaps: [at("2026-12-07", 22, 15)], active: [at("2026-12-07", 23, 50)] });
      expect(g).toMatchObject({ asleepAt: at("2026-12-07", 22, 35), bedSource: "tap" });
    });

    it("without a tap, takes the last activity before 6 AM, ignoring the evening after", () => {
      const g = guessNight({ ...base, active: [at("2026-12-07", 21, 0), at("2026-12-07", 23, 31), at(wakeOn, 19, 0)] });
      expect(g).toMatchObject({ asleepAt: at("2026-12-07", 23, 31), bedSource: "activity" });
    });

    it("without signals, uses the usual bedtime, then 11 PM", () => {
      const recent = [night("2026-12-07", [23, 0], [7, 0]), night("2026-12-06", [23, 30], [7, 0]), night("2026-12-05", [0, 30], [7, 0])];
      expect(guessNight({ ...base, recent })).toMatchObject({ asleepAt: at("2026-12-07", 23, 30), bedSource: "usual" });
      expect(guessNight(base)).toMatchObject({ asleepAt: at("2026-12-07", 23, 0), bedSource: "default" });
    });

    it("takes the wake time from the first activity after 4 AM, then the usual time, then the target", () => {
      expect(guessNight({ ...base, active: [at(wakeOn, 3, 50), at(wakeOn, 6, 58), at(wakeOn, 7, 30)] })).toMatchObject({ awakeAt: at(wakeOn, 6, 58), wakeSource: "activity" });
      const recent = [night("2026-12-07", [23, 0], [6, 30]), night("2026-12-06", [23, 0], [6, 45]), night("2026-12-05", [23, 0], [8, 0])];
      expect(guessNight({ ...base, recent })).toMatchObject({ awakeAt: at(wakeOn, 6, 45), wakeSource: "usual" });
      expect(guessNight(base)).toMatchObject({ awakeAt: at(wakeOn, 7, 0), wakeSource: "target" });
    });

    it("never guesses a wake time in the future", () => {
      const now = at(wakeOn, 5, 10);
      expect(guessNight({ ...base, now }).awakeAt).toEqual(now);
    });

    it("never guesses a night over 16 hours", () => {
      const g = guessNight({ ...base, now: at(wakeOn, 12), bedTaps: [at("2026-12-07", 18, 5)], active: [at(wakeOn, 11, 30)] });
      expect(g.awakeAt).toEqual(at(wakeOn, 11, 30));
      expect(g.asleepAt).toEqual(new Date(at(wakeOn, 11, 30).getTime() - 16 * 3_600_000));
    });

    it("does not take an early-morning activity as bedtime once that activity is the wake-up", () => {
      const g = guessNight({ ...base, active: [at(wakeOn, 5, 0)] });
      expect(g).toMatchObject({ awakeAt: at(wakeOn, 5, 0), bedSource: "default" });
    });

    it("files a late tap in Auckland under the next day there", () => {
      const auckland: SleepPrefs = { ...prefs, timeZone: "Pacific/Auckland" };
      const tap = new Date("2026-12-08T10:30:00.000Z"); // 23:30 on Dec 8 in Auckland
      const g = guessNight({ ...base, wakeOn: "2026-12-09", now: at("2026-12-09", 11, 0, "Pacific/Auckland"), prefs: auckland, bedTaps: [tap] });
      expect(g).toMatchObject({ asleepAt: new Date(tap.getTime() + 20 * 60_000), bedSource: "tap" });
    });
  });

  it("counts real elapsed time across a clock change", () => {
    expect(sleptMinutes(night("2026-03-08", [23, 0], [7, 0]))).toBe(420);
  });

  describe("sleepDebt", () => {
    const today = "2026-12-08";
    it("adds up what each logged night fell short, net of extra sleep", () => {
      const nights = [night("2026-12-06", [23, 30], [7, 0]), night("2026-12-07", [0, 20], [7, 0]), night(today, [22, 40], [7, 0])];
      expect(nights.map(sleptMinutes)).toEqual([450, 400, 500]);
      expect(sleepDebt(nights, today, 480)).toBe(90);
    });
    it("ignores nights older than 14 days and never goes below zero", () => {
      expect(sleepDebt([night(addDays(today, -15), [3, 0], [7, 0])], today, 480)).toBe(0);
      expect(sleepDebt([night(addDays(today, -13), [3, 0], [7, 0])], today, 480)).toBe(240);
      expect(sleepDebt([night(today, [21, 0], [7, 0])], today, 480)).toBe(0);
    });
  });

  it("sets tonight's bedtime to pay back at most 45 minutes", () => {
    expect(tonightTarget(prefs, 300)).toEqual({ bedMinutes: 1335, payback: 45 });
    expect(tonightTarget(prefs, 10)).toEqual({ bedMinutes: 1370, payback: 10 });
    expect(tonightTarget(prefs, 0)).toEqual({ bedMinutes: 1380, payback: 0 });
  });

  it("counts consecutive nights in bed within 30 minutes of the target", () => {
    const nights = [night("2026-12-06", [23, 45], [7, 0]), night("2026-12-07", [23, 25], [7, 0]), night("2026-12-08", [23, 20], [7, 0])];
    expect(onTimeStreak(nights, prefs)).toBe(2);
    expect(onTimeStreak([night("2026-12-08", [23, 31], [7, 0])], prefs)).toBe(0);
    // A run that ended days ago is not a current streak.
    expect(onTimeStreak(nights, prefs, addDays(nights[nights.length - 1].wakeOn, 3))).toBe(0);
    expect(onTimeStreak(nights, prefs, addDays(nights[nights.length - 1].wakeOn, 1))).toBe(2);
  });

  it("measures how much bedtime varies, across midnight", () => {
    expect(bedtimeSpread([night("2026-12-07", [23, 0], [7, 0]), night("2026-12-08", [1, 0], [8, 0])], tz)).toBe(60);
    expect(bedtimeSpread([night("2026-12-08", [23, 0], [7, 0])], tz)).toBeNull();
  });

  it("measures how much later Friday and Saturday nights start", () => {
    // Dec 4 2026 is a Friday: nights waking Dec 5 and Dec 6 began on Friday and Saturday.
    const week = [night("2026-12-03", [23, 0], [7, 0]), night("2026-12-04", [23, 0], [7, 0]), night("2026-12-05", [1, 0], [9, 0]), night("2026-12-06", [1, 0], [9, 0])];
    expect(weekendDrift(week, tz)).toBe(120);
    expect(weekendDrift(week.slice(0, 3), tz)).toBeNull();
  });

  it("writes durations as hours and minutes", () => {
    expect(fmtDuration(503)).toBe("8h 23m");
    expect(fmtDuration(480)).toBe("8h 00m");
    expect(fmtDuration(45)).toBe("45m");
  });

  it("places a night on a 9 PM to 11 AM chart, clamped to its edges", () => {
    expect(chartBar(night("2026-12-08", [23, 0], [7, 0]), tz)).toEqual({ top: 2 / 14, height: 8 / 14 });
    const long = chartBar(night("2026-12-08", [20, 0], [12, 0]), tz);
    expect(long.top).toBe(0);
    expect(long.top + long.height).toBe(1);
  });

  it("picks which sleep row Today shows", () => {
    const guess = { asleepAt: "", awakeAt: "", bedSource: "tap", wakeSource: "activity" };
    const logged = { id: "n", wakeOn: "2026-12-08", asleepAt: "", awakeAt: "", minutes: 480 };
    const open = { lastNight: null, guess, bedTappedTonight: false };
    expect(todayRow(open, 400, false)).toBe("morning");
    expect(todayRow(open, 400, true)).toBeNull();
    expect(todayRow(open, 200, false)).toBeNull();
    expect(todayRow({ lastNight: logged, guess: null, bedTappedTonight: false }, 600, false)).toBe("logged");
    expect(todayRow({ lastNight: logged, guess: null, bedTappedTonight: false }, 720, false)).toBeNull();
    expect(todayRow({ lastNight: logged, guess: null, bedTappedTonight: false }, 1230, false)).toBe("evening");
    expect(todayRow({ lastNight: logged, guess: null, bedTappedTonight: true }, 1230, false)).toBeNull();
    expect(todayRow(open, 1000, false)).toBeNull();
  });

  it("nudges 30 minutes before bedtime, across midnight", () => {
    expect(windDownAt(1335)).toBe(1305);
    expect(windDownAt(10)).toBe(1420);
  });

  describe("clock-change nights", () => {
    it("draws a night where the clock says, on both clock changes", () => {
      expect(chartBar(night("2026-03-08", [23, 0], [7, 0]), tz)).toEqual({ top: 2 / 14, height: 8 / 14 });
      expect(chartBar(night("2026-11-01", [23, 0], [7, 0]), tz)).toEqual({ top: 2 / 14, height: 8 / 14 });
    });
    it("sees the same 3:30 AM bedtime as the same, across a clock change", () => {
      expect(bedtimeSpread([night("2026-03-07", [3, 30], [9, 0]), night("2026-03-08", [3, 30], [9, 0])], tz)).toBe(0);
      expect(bedtimeSpread([night("2026-10-31", [3, 30], [9, 0]), night("2026-11-01", [3, 30], [9, 0])], tz)).toBe(0);
    });
    it("guesses the usual bedtime by the clock on the night clocks spring forward", () => {
      const recent = [night("2026-03-07", [3, 30], [9, 0])];
      expect(guessNight({ ...base, wakeOn: "2026-03-08", now: at("2026-03-08", 11), recent }).asleepAt).toEqual(at("2026-03-08", 3, 30));
    });
  });

  describe("a guess that would end before it starts", () => {
    it("falls back to waking minus the need when the usual bedtime is after now", () => {
      const recent = [night("2026-12-07", [5, 0], [13, 0])];
      const now = at(wakeOn, 4, 30);
      const g = guessNight({ ...base, now, recent });
      expect(g.awakeAt).toEqual(now);
      expect(g.asleepAt).toEqual(new Date(now.getTime() - 480 * 60_000));
      expect(g.bedSource).toBe("default");
    });
  });

  it("checks a night typed into the dialog, including a day already logged", () => {
    const now = at(wakeOn, 10);
    const ok = { wakeOn, asleepAt: at("2026-12-07", 23), awakeAt: at(wakeOn, 7), now, taken: [] as string[] };
    expect(nightFormError(ok)).toBeNull();
    expect(nightFormError({ ...ok, awakeAt: at("2026-12-07", 22) })).toMatch(/after bedtime/);
    expect(nightFormError({ ...ok, asleepAt: at("2026-12-07", 14) })).toMatch(/16 hours/);
    expect(nightFormError({ ...ok, awakeAt: at(wakeOn, 10, 10) })).toMatch(/hasn't happened/);
    expect(nightFormError({ ...ok, taken: [wakeOn] })).toMatch(/already logged/);
  });

  it("places tonight's target on the chart, bedtimes after midnight included", () => {
    expect(targetBand(23 * 60, 7 * 60)).toEqual({ top: 2 / 14, height: 8 / 14 });
    expect(targetBand(60, 9 * 60)).toEqual({ top: 4 / 14, height: 8 / 14 });
  });
});

it("counts a bedtime from 6 PM until 6 AM, and calls the rest a nap", () => {
  expect([18, 19, 23, 0, 2, 5].every((h) => isBedtime(h * 60))).toBe(true);
  expect(isBedtime(6 * 60 - 1)).toBe(true);
  expect([6, 9, 14].some((h) => isBedtime(h * 60))).toBe(false);
  expect(isBedtime(18 * 60 - 1)).toBe(false);
});
