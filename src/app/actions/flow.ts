"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import {
  deleteFlow, discardFlow, finishFlow, getFlowSummary, logFlow, pauseFlow, resumeFlow, skipBreak, startFlow, taskFocus, updateFlowPresets, updateFlowSettings,
  type FlowSettingsInput, type FlowStartInput,
} from "@/server/flow";

const logSchema = z.object({
  startedAt: z.iso.datetime(),
  minutes: z.number().int().min(1).max(180),
  label: z.string().max(120).nullish(),
  taskId: z.string().min(1).max(128).nullish(),
  listId: z.string().min(1).max(128).nullish(),
});
export type FlowLogForm = z.infer<typeof logSchema>;

export async function fetchFlow() {
  const user = await requireUser();
  return getFlowSummary(user.id);
}
/** Finished focus sessions per task, for the signed-in person's own tasks. */
export async function fetchTaskFocus(since?: string) {
  const user = await requireUser();
  return taskFocus(user.id, undefined, since ? new Date(z.iso.datetime().parse(since)) : undefined);
}
export async function startFlowAction(input: FlowStartInput) {
  const user = await requireUser();
  return startFlow(user.id, input);
}
export async function pauseFlowAction() {
  const user = await requireUser();
  await pauseFlow(user.id);
}
export async function resumeFlowAction() {
  const user = await requireUser();
  await resumeFlow(user.id);
}
const shownId = z.string().min(1).max(128).optional();
/** Both end only the session the person saw, never one started on another device since. */
export async function finishFlowAction(shown?: string) {
  const user = await requireUser();
  await finishFlow(user.id, new Date(), { only: shownId.parse(shown) });
}
export async function discardFlowAction(shown?: string) {
  const user = await requireUser();
  await discardFlow(user.id, new Date(), shownId.parse(shown));
}
export async function skipBreakAction() {
  const user = await requireUser();
  await skipBreak(user.id);
}
export async function logFlowAction(input: FlowLogForm) {
  const user = await requireUser();
  const f = logSchema.parse(input);
  return logFlow(user.id, { ...f, startedAt: new Date(f.startedAt) });
}
export async function deleteFlowAction(id: string) {
  const user = await requireUser();
  await deleteFlow(user.id, z.string().min(1).max(128).parse(id));
}
export async function saveFlowPresets(presets: unknown) {
  const user = await requireUser();
  await updateFlowPresets(user.id, presets);
}
export async function saveFlowSettings(input: FlowSettingsInput) {
  const user = await requireUser();
  await updateFlowSettings(user.id, input);
}
