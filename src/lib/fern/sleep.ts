import { addDays, diffDays, utcToZoned, zonedTimeToUtc } from "./dates";

/** The fixed rules of the sleep tracker (minutes, unless named otherwise). */
export const SLEEP = { fallAsleep: 20, paybackCap: 45, windowDays: 14, onTimeSlack: 30, maxNight: 16 * 60, defaultBed: 23 * 60 } as const;

export type Night = { wakeOn: string; asleepAt: Date; awakeAt: Date };
export type SleepPrefs = { needMinutes: number; wakeMinutes: number; timeZone: string };

const MIN = 60_000;
const EVENING = 18 * 60; // bedtimes are measured from 6 PM on the evening before the wake day
const MORNING = 4 * 60; // the earliest a morning can start
const NIGHT_ENDS = 6 * 60; // the latest a bedtime can be
const NOON = 12 * 60;
const RECENT = 7; // nights that make up "usual"

/** Real time asleep, so a night across a clock change counts the hour it really was. */
export const sleptMinutes = (n: Night): number => Math.round((n.awakeAt.getTime() - n.asleepAt.getTime()) / MIN);

/** 6 PM on the evening before `wakeOn`, the zero point for comparing bedtimes across midnight. */
const eveningOf = (wakeOn: string, tz: string) => zonedTimeToUtc(addDays(wakeOn, -1), EVENING, tz);
/**
 * Where an instant sits by the clock, in minutes after 6 PM on the evening before `wakeOn`: 11 PM is 300, 1 AM is 420.
 * Clock readings, not elapsed time, so a 3:30 AM bedtime reads the same on the night clocks change.
 */
const wallOffset = (at: Date, wakeOn: string, tz: string) => {
  const z = utcToZoned(at, tz);
  return diffDays(z.ymd, addDays(wakeOn, -1)) * 1440 + z.minutes - EVENING;
};
const bedOffset = (n: Night, tz: string) => wallOffset(n.asleepAt, n.wakeOn, tz);
/** The instant the clock reads `offset` minutes after 6 PM on the evening before `wakeOn`. */
const fromWallOffset = (offset: number, wakeOn: string, tz: string) => {
  const total = EVENING + offset;
  return zonedTimeToUtc(addDays(wakeOn, -1 + Math.floor(total / 1440)), ((total % 1440) + 1440) % 1440, tz);
};

/** The lower middle value. */
function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Whether a Going to bed tap at this minute of the day can be a bedtime. At other times it would be a nap, which Fern does not track. */
export const isBedtime = (minutes: number): boolean => minutes >= EVENING || minutes < NIGHT_ENDS;

/**
 * The morning's best guess at last night. Bedtime: a Going to bed tap (plus time to fall asleep), else the last time
 * Fern was in use that evening, else the usual bedtime, else 11 PM. Wake time: the first use after 4 AM, else the usual
 * time, else the target. Never in the future and never longer than 16 hours.
 */
export function guessNight(input: { wakeOn: string; now: Date; prefs: SleepPrefs; recent: Night[]; bedTaps: Date[]; active: Date[] }): {
  asleepAt: Date; awakeAt: Date; bedSource: "tap" | "activity" | "usual" | "default"; wakeSource: "activity" | "usual" | "target";
} {
  const { wakeOn, now, prefs, bedTaps, active } = input;
  const tz = prefs.timeZone;
  const recent = [...input.recent].filter((n) => n.wakeOn < wakeOn).sort((a, b) => (a.wakeOn < b.wakeOn ? 1 : -1)).slice(0, RECENT);

  const morning = zonedTimeToUtc(wakeOn, MORNING, tz).getTime(), noon = zonedTimeToUtc(wakeOn, NOON, tz).getTime();
  const firstUse = active.map((d) => d.getTime()).filter((t) => t >= morning && t < noon).sort((a, b) => a - b)[0];
  const usualWake = median(recent.map((n) => utcToZoned(n.awakeAt, tz).minutes));
  let awakeAt: Date, wakeSource: "activity" | "usual" | "target";
  if (firstUse !== undefined) [awakeAt, wakeSource] = [new Date(firstUse), "activity"];
  else if (usualWake !== null) [awakeAt, wakeSource] = [zonedTimeToUtc(wakeOn, usualWake, tz), "usual"];
  else [awakeAt, wakeSource] = [zonedTimeToUtc(wakeOn, prefs.wakeMinutes, tz), "target"];
  if (awakeAt > now) awakeAt = now;

  // A bedtime signal has to come well before waking: an early-morning use is the wake-up, not the bedtime.
  const from = eveningOf(wakeOn, tz).getTime();
  const until = Math.min(zonedTimeToUtc(wakeOn, NIGHT_ENDS, tz).getTime(), awakeAt.getTime() - 60 * MIN);
  const latest = (list: Date[]) => list.map((d) => d.getTime()).filter((t) => t >= from && t < until).sort((a, b) => b - a)[0];
  const tap = latest(bedTaps), lastUse = latest(active);
  const usualBed = median(recent.map((n) => bedOffset(n, tz)));
  let asleepAt: Date, bedSource: "tap" | "activity" | "usual" | "default";
  if (tap !== undefined) [asleepAt, bedSource] = [new Date(tap + SLEEP.fallAsleep * MIN), "tap"];
  else if (lastUse !== undefined) [asleepAt, bedSource] = [new Date(lastUse), "activity"];
  else if (usualBed !== null) [asleepAt, bedSource] = [fromWallOffset(usualBed, wakeOn, tz), "usual"];
  else [asleepAt, bedSource] = [zonedTimeToUtc(addDays(wakeOn, -1), SLEEP.defaultBed, tz), "default"];
  // A usual or default bedtime can land after an early wake-up (a late sleeper opening Fern at 4 AM): count back the need instead.
  if (asleepAt.getTime() > awakeAt.getTime() - 60 * MIN) [asleepAt, bedSource] = [new Date(awakeAt.getTime() - prefs.needMinutes * MIN), "default"];

  if (awakeAt.getTime() - asleepAt.getTime() > SLEEP.maxNight * MIN) asleepAt = new Date(awakeAt.getTime() - SLEEP.maxNight * MIN);
  return { asleepAt, awakeAt, bedSource, wakeSource };
}

/** Sleep owed over the last 14 wake days, in minutes. Only logged nights count, so a forgotten night costs nothing. */
export function sleepDebt(nights: Night[], today: string, needMinutes: number): number {
  const inWindow = nights.filter((n) => { const age = diffDays(today, n.wakeOn); return age >= 0 && age < SLEEP.windowDays; });
  return Math.max(0, inWindow.reduce((owed, n) => owed + needMinutes - sleptMinutes(n), 0));
}

/** Tonight's bedtime (minutes after midnight): wake time minus the need, minus up to 45 minutes paid back. */
export function tonightTarget(prefs: Pick<SleepPrefs, "needMinutes" | "wakeMinutes">, debt: number): { bedMinutes: number; payback: number } {
  const payback = Math.min(SLEEP.paybackCap, Math.max(0, debt));
  return { bedMinutes: (((prefs.wakeMinutes - prefs.needMinutes - payback) % 1440) + 1440) % 1440, payback };
}

/** Nights in a row, ending with the latest, asleep within 30 minutes of the plain target (wake time minus need). */
export function onTimeStreak(nights: Night[], prefs: SleepPrefs, today?: string): number {
  const target = 24 * 60 - EVENING + prefs.wakeMinutes - prefs.needMinutes; // as minutes after 6 PM: 360 is midnight
  const newest = [...nights].sort((a, b) => (a.wakeOn < b.wakeOn ? 1 : -1));
  let streak = 0;
  // A run that ended more than a day ago (a missed night is a break) is not a current streak.
  if (today && newest.length && diffDays(today, newest[0].wakeOn) > 1) return 0;
  for (let i = 0; i < newest.length; i++) {
    if (i > 0 && diffDays(newest[i - 1].wakeOn, newest[i].wakeOn) !== 1) break; // a night with no log ends the run
    if (bedOffset(newest[i], prefs.timeZone) > target + SLEEP.onTimeSlack) break;
    streak++;
  }
  return streak;
}

/** How far bedtimes stray from their average (standard deviation, minutes); null with fewer than 2 nights. */
export function bedtimeSpread(nights: Night[], tz: string): number | null {
  if (nights.length < 2) return null;
  const beds = nights.map((n) => bedOffset(n, tz));
  const mean = beds.reduce((a, b) => a + b, 0) / beds.length;
  return Math.round(Math.sqrt(beds.reduce((a, b) => a + (b - mean) ** 2, 0) / beds.length));
}

/** Nights that began on a Friday or Saturday. */
const isWeekendNight = (n: Night) => [5, 6].includes(new Date(addDays(n.wakeOn, -1) + "T00:00:00Z").getUTCDay());

/** How much later Friday and Saturday nights start than the rest, in minutes; null until each side has 2 nights. */
export function weekendDrift(nights: Night[], tz: string): number | null {
  const weekend = nights.filter(isWeekendNight), rest = nights.filter((n) => !isWeekendNight(n));
  if (weekend.length < 2 || rest.length < 2) return null;
  const avg = (list: Night[]) => list.reduce((a, n) => a + bedOffset(n, tz), 0) / list.length;
  return Math.round(avg(weekend) - avg(rest));
}

/** "8h 23m", or "45m" under an hour. */
export function fmtDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

const CHART_FROM = 21 * 60 - EVENING, CHART_SPAN = 14 * 60; // 9 PM to 11 AM, in minutes after 6 PM

/** Where a night sits on the sleep chart, as fractions of a 9 PM to 11 AM axis (clamped to it). */
export function chartBar(night: Night, tz: string): { top: number; height: number } {
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const start = clamp((bedOffset(night, tz) - CHART_FROM) / CHART_SPAN);
  const end = clamp((wallOffset(night.awakeAt, night.wakeOn, tz) - CHART_FROM) / CHART_SPAN);
  return { top: start, height: end - start };
}

/**
 * Which sleep row Today shows at `localMinutes` (minutes after local midnight): the morning check (4 AM to noon, until
 * logged or dismissed), last night's result (once logged, until noon), the bedtime row (8 PM to midnight, until "Going to
 * bed" is tapped), or nothing.
 */
export function todayRow(
  summary: { lastNight: unknown | null; guess: unknown | null; bedTappedTonight: boolean },
  localMinutes: number,
  dismissed: boolean,
): "morning" | "logged" | "evening" | null {
  if (localMinutes >= MORNING && localMinutes < NOON) {
    if (summary.lastNight) return "logged";
    return summary.guess && !dismissed ? "morning" : null;
  }
  if (localMinutes >= 20 * 60) return summary.bedTappedTonight ? null : "evening";
  return null;
}

/** When to nudge someone to wind down: 30 minutes before tonight's bedtime (minutes after midnight). */
export const windDownAt = (bedMinutes: number): number => (((bedMinutes - 30) % 1440) + 1440) % 1440;

/** What is wrong with a night typed into the dialog, or null. `taken` lists wake days already logged (other than the one being edited). */
export function nightFormError(n: { wakeOn: string; asleepAt: Date; awakeAt: Date; now: Date; taken: string[] }): string | null {
  const minutes = sleptMinutes(n);
  if (minutes <= 0) return "Wake time has to be after bedtime.";
  if (minutes > SLEEP.maxNight) return "A night can be at most 16 hours.";
  if (n.awakeAt.getTime() > n.now.getTime() + 5 * MIN) return "That wake time hasn't happened yet.";
  if (n.taken.includes(n.wakeOn)) return "You already logged that night. Tap it on the chart to change it.";
  return null;
}

/** The target night (bedtime to wake time, minutes after midnight) on the 9 PM to 11 AM chart, clamped to it. */
export function targetBand(bedMinutes: number, wakeMinutes: number): { top: number; height: number } {
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const bed = (bedMinutes - EVENING + 1440) % 1440, wake = wakeMinutes + 1440 - EVENING;
  const top = clamp((bed - CHART_FROM) / CHART_SPAN), end = clamp((wake - CHART_FROM) / CHART_SPAN);
  return { top, height: Math.max(0, end - top) };
}
