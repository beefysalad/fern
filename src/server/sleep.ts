import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { addDays, fromDbDate, toDbDate, todayIn, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";
import { bedtimeSpread, guessNight, isBedtime, onTimeStreak, SLEEP, sleepDebt, sleptMinutes, tonightTarget, weekendDrift, type Night, type SleepPrefs } from "@/lib/fern/sleep";

export type SleepNightView = { id: string; wakeOn: string; asleepAt: string; awakeAt: string; minutes: number };
export type SleepSummary = {
  /** Today in the person's zone. */
  today: string;
  prefs: { needMinutes: number; wakeMinutes: number; reminder: boolean; timeZone: string };
  /** The last 14 wake days that have a night logged, oldest first. */
  nights: SleepNightView[];
  /** The night that ended this morning, once logged. */
  lastNight: SleepNightView | null;
  /** The morning's guess at last night; null once it is logged. */
  guess: { asleepAt: string; awakeAt: string; bedSource: string; wakeSource: string } | null;
  debt: number;
  target: { bedMinutes: number; payback: number };
  streak: number;
  spread: number | null;
  drift: number | null;
  /** A Going to bed tap tonight (since 6 PM, counting until 4 AM). */
  bedTappedTonight: boolean;
  /** The last Going to bed tap between 6 PM and 6 AM, until noon or until that night is logged. Null when the person is up. */
  inBedSince: string | null;
};

const MIN = 60_000;
const BED_UNTIL = 6 * 60; // a bedtime counts from 6 PM to 6 AM
const ACTIVE_FROM = 18 * 60, ACTIVE_UNTIL = 12 * 60; // activity only matters from 6 PM to noon
const NIGHT_UNTIL = 4 * 60; // "tonight" lasts until 4 AM
const THROTTLE_MS = 10 * MIN;
const KEEP_MS = 30 * 86_400_000;

async function sleepPrefs(userId: string): Promise<SleepSummary["prefs"]> {
  const row = await db.preference.findUnique({ where: { userId }, select: { timeZone: true, sleepNeedMinutes: true, wakeMinutes: true, sleepReminder: true } });
  return { timeZone: row?.timeZone ?? "UTC", needMinutes: row?.sleepNeedMinutes ?? 480, wakeMinutes: row?.wakeMinutes ?? 420, reminder: row?.sleepReminder ?? true };
}

type Row = { id: string; wakeOn: Date; asleepAt: Date; awakeAt: Date };
const toNight = (r: Row): Night => ({ wakeOn: fromDbDate(r.wakeOn), asleepAt: r.asleepAt, awakeAt: r.awakeAt });
const toView = (r: Row): SleepNightView => ({ id: r.id, wakeOn: fromDbDate(r.wakeOn), asleepAt: r.asleepAt.toISOString(), awakeAt: r.awakeAt.toISOString(), minutes: sleptMinutes(toNight(r)) });

/** When bedtimes count for this night: from 6 PM to 6 AM. Until noon it is the night that began yesterday. */
const nightOf = (tz: string, now: Date): { from: Date; to: Date } => {
  const { ymd, minutes } = utcToZoned(now, tz), evening = minutes >= ACTIVE_UNTIL ? ymd : addDays(ymd, -1);
  return { from: zonedTimeToUtc(evening, ACTIVE_FROM, tz), to: zonedTimeToUtc(addDays(evening, 1), BED_UNTIL, tz) };
};

export async function getSleepSummary(userId: string, now: Date = new Date()): Promise<SleepSummary> {
  const prefs = await sleepPrefs(userId);
  const tz = prefs.timeZone;
  const today = todayIn(tz, now);
  const rows = await db.sleepNight.findMany({
    where: { userId, wakeOn: { gte: toDbDate(addDays(today, -(SLEEP.windowDays - 1))), lte: toDbDate(today) } },
    orderBy: { wakeOn: "asc" },
    select: { id: true, wakeOn: true, asleepAt: true, awakeAt: true },
  });
  const nights = rows.map(toNight);
  const lastRow = rows.find((r) => fromDbDate(r.wakeOn) === today) ?? null;
  const p: SleepPrefs = { needMinutes: prefs.needMinutes, wakeMinutes: prefs.wakeMinutes, timeZone: tz };

  // Signals from 6 PM yesterday on cover both last night's guess and tonight's tap.
  const signals = await db.sleepSignal.findMany({
    where: { userId, at: { gte: new Date(now.getTime() - 2 * 86_400_000) } },
    select: { kind: true, at: true },
  });
  const taps = signals.filter((s) => s.kind === "BED_TAP").map((s) => s.at);
  const active = signals.filter((s) => s.kind === "ACTIVE").map((s) => s.at);
  const g = lastRow ? null : guessNight({ wakeOn: today, now, prefs: p, recent: nights, bedTaps: taps, active });
  // Tonight runs from 6 PM until 4 AM: after midnight it is still the evening that started yesterday.
  const local = utcToZoned(now, tz).minutes;
  const tonightFrom = local >= ACTIVE_FROM ? zonedTimeToUtc(today, ACTIVE_FROM, tz) : local < NIGHT_UNTIL ? zonedTimeToUtc(addDays(today, -1), ACTIVE_FROM, tz) : null;
  const nightFrom = nightOf(tz, now).from;
  const toBed = taps.filter((t) => t >= nightFrom && isBedtime(utcToZoned(t, tz).minutes)).sort((a, b) => b.getTime() - a.getTime())[0];
  const debt = sleepDebt(nights, today, p.needMinutes);
  return {
    today, prefs,
    nights: rows.map(toView),
    lastNight: lastRow && toView(lastRow),
    guess: g && { asleepAt: g.asleepAt.toISOString(), awakeAt: g.awakeAt.toISOString(), bedSource: g.bedSource, wakeSource: g.wakeSource },
    debt,
    target: tonightTarget(p, debt),
    streak: onTimeStreak(nights, p, today),
    spread: bedtimeSpread(nights, tz),
    drift: weekendDrift(nights, tz),
    bedTappedTonight: tonightFrom !== null && taps.some((t) => t >= tonightFrom),
    inBedSince: toBed && !(lastRow && lastRow.awakeAt >= toBed) ? toBed.toISOString() : null,
  };
}

const nightSchema = z.object({
  wakeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  asleepAt: z.date(),
  awakeAt: z.date(),
  source: z.enum(["GUESS_CONFIRMED", "EDITED", "MANUAL"]),
});
export type NightInput = z.infer<typeof nightSchema>;

/** Logs a night (one per wake day: saving again replaces it). */
export async function saveNight(userId: string, input: NightInput, opts: { createOnly?: boolean } = {}): Promise<SleepNightView> {
  const { wakeOn, asleepAt, awakeAt, source } = nightSchema.parse(input);
  if (awakeAt <= asleepAt) throw new Error("You have to be awake after you fall asleep");
  if (awakeAt.getTime() - asleepAt.getTime() > SLEEP.maxNight * MIN) throw new Error("A night can be at most 16 hours");
  if (awakeAt.getTime() > Date.now() + 5 * MIN) throw new Error("That wake time is in the future");
  const { timeZone } = await sleepPrefs(userId);
  if (utcToZoned(awakeAt, timeZone).ymd !== wakeOn) throw new Error("The wake time is not on that day");
  const day = toDbDate(wakeOn);
  // One save at a time per person, so two nights saved together can't both pass the overlap check.
  const row = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sleep:" + userId}))`;
    // Checked under the lock, so two create-only saves for one day can't both pass.
    if (opts.createOnly && await tx.sleepNight.findFirst({ where: { userId, wakeOn: day }, select: { id: true } })) {
      throw new Error("A night is already logged for that day. Edit it in the Fern app.");
    }
    const [before, after] = await Promise.all([
      tx.sleepNight.findFirst({ where: { userId, wakeOn: { lt: day } }, orderBy: { wakeOn: "desc" }, select: { awakeAt: true } }),
      tx.sleepNight.findFirst({ where: { userId, wakeOn: { gt: day } }, orderBy: { wakeOn: "asc" }, select: { asleepAt: true } }),
    ]);
    if ((before && before.awakeAt > asleepAt) || (after && after.asleepAt < awakeAt)) throw new Error("That night overlaps the night before or after it");
    return tx.sleepNight.upsert({
      where: { userId_wakeOn: { userId, wakeOn: day } },
      create: { userId, wakeOn: day, asleepAt, awakeAt, source },
      update: { asleepAt, awakeAt, source },
      select: { id: true, wakeOn: true, asleepAt: true, awakeAt: true },
    });
  });
  return toView(row);
}

export async function deleteNight(userId: string, id: string): Promise<void> {
  await db.sleepNight.deleteMany({ where: { id, userId } });
}

const dropOldSignals = (userId: string, now: Date) => db.sleepSignal.deleteMany({ where: { userId, at: { lt: new Date(now.getTime() - KEEP_MS) } } });

/** Notes a Going to bed tap. The id it returns takes it back. */
export async function noteBedtime(userId: string, now: Date = new Date()): Promise<string> {
  const { id } = await db.sleepSignal.create({ data: { userId, kind: "BED_TAP", at: now }, select: { id: true } });
  await dropOldSignals(userId, now);
  return id;
}

/** The same for a tap that must not replace an earlier one: null, and nothing stored, when this night already has one or it is daytime. */
export async function noteFirstBedtime(userId: string, now: Date = new Date()): Promise<string | null> {
  const { timeZone } = await sleepPrefs(userId);
  const { from, to } = nightOf(timeZone, now);
  if (now < from || now >= to) return null;
  // Checked and stored together, so two tabs can't both be the first, whichever gets here first.
  const id = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"signal:" + userId}))`;
    if (await tx.sleepSignal.findFirst({ where: { userId, kind: "BED_TAP", at: { gte: from, lt: to } }, select: { id: true } })) return null;
    return (await tx.sleepSignal.create({ data: { userId, kind: "BED_TAP", at: now }, select: { id: true } })).id;
  });
  if (id) await dropOldSignals(userId, now);
  return id;
}

/** Takes back one Going to bed tap. An earlier one the same evening counts again. */
export async function removeBedtime(userId: string, id: string): Promise<void> {
  await db.sleepSignal.deleteMany({ where: { id, userId, kind: "BED_TAP" } });
}

/**
 * Notes a Going to bed tap, or that Fern is in use (kept only from 6 PM to noon, and at most once every 10 minutes).
 * Returns whether anything was stored. Signals older than 30 days are dropped as it goes.
 */
export async function recordSignal(userId: string, kind: "BED_TAP" | "ACTIVE", now: Date = new Date()): Promise<boolean> {
  if (kind === "BED_TAP") {
    await noteBedtime(userId, now);
    return true;
  }
  const prune = () => dropOldSignals(userId, now);
  const { timeZone } = await sleepPrefs(userId);
  const minutes = utcToZoned(now, timeZone).minutes;
  if (minutes < ACTIVE_FROM && minutes >= ACTIVE_UNTIL) {
    await prune(); // pings outside the window store nothing, but still keep the 30-day promise
    return false;
  }
  // The throttle check and the insert happen together, so two tabs can't both slip inside one window.
  const stored = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"signal:" + userId}))`;
    const recent = await tx.sleepSignal.findFirst({ where: { userId, kind, at: { gt: new Date(now.getTime() - THROTTLE_MS) } }, select: { id: true } });
    if (recent) return false;
    await tx.sleepSignal.create({ data: { userId, kind, at: now } });
    return true;
  });
  if (stored) await prune();
  return stored;
}

const settingsSchema = z.object({
  needMinutes: z.number().int().min(240).max(720),
  wakeMinutes: z.number().int().min(0).max(1439),
  reminder: z.boolean(),
});
export type SleepSettingsInput = z.infer<typeof settingsSchema>;

export async function updateSleepSettings(userId: string, input: SleepSettingsInput): Promise<void> {
  const { needMinutes, wakeMinutes, reminder } = settingsSchema.parse(input);
  const data = { sleepNeedMinutes: needMinutes, wakeMinutes, sleepReminder: reminder };
  await db.preference.upsert({ where: { userId }, update: data, create: { userId, ...data } });
}
