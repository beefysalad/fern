"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { deleteNight, getSleepSummary, noteBedtime, noteFirstBedtime, recordSignal, removeBedtime, saveNight, updateSleepSettings, type SleepSettingsInput } from "@/server/sleep";

const nightSchema = z.object({
  wakeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  asleepAt: z.iso.datetime(),
  awakeAt: z.iso.datetime(),
  source: z.enum(["GUESS_CONFIRMED", "EDITED", "MANUAL"]),
});
export type NightForm = z.infer<typeof nightSchema>;

export async function fetchSleep() {
  const user = await requireUser();
  return getSleepSummary(user.id);
}
export async function logNight(input: NightForm) {
  const user = await requireUser();
  const n = nightSchema.parse(input);
  return saveNight(user.id, { ...n, asleepAt: new Date(n.asleepAt), awakeAt: new Date(n.awakeAt) });
}
export async function removeNight(id: string) {
  const user = await requireUser();
  await deleteNight(user.id, z.string().min(1).max(128).parse(id));
}
/** "Going to bed": notes the moment, for tomorrow morning's guess. Returns what `undoGoingToBed` needs. */
export async function goingToBed() {
  const user = await requireUser();
  return noteBedtime(user.id);
}
/** The bed in Virtual Home: the same, but it never replaces a bedtime this night already has. Null when there was one. */
export async function lieDown() {
  const user = await requireUser();
  return noteFirstBedtime(user.id);
}
export async function undoGoingToBed(id: string) {
  const user = await requireUser();
  await removeBedtime(user.id, z.string().min(1).max(128).parse(id));
}
/** Fern is in use: an evening or morning moment for the guess (the server decides whether to keep it). */
export async function pingActivity() {
  const user = await requireUser();
  await recordSignal(user.id, "ACTIVE");
}
export async function saveSleepSettings(input: SleepSettingsInput) {
  const user = await requireUser();
  await updateSleepSettings(user.id, input);
}
