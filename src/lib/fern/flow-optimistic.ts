import type { FlowPreset } from "./flow";
import type { FlowSettingsInput, FlowStartInput, FlowSummary } from "@/server/flow";

/** The id of a session shown before the server has answered. */
export const PROVISIONAL_ID = "pending";

export function optimisticStart(s: FlowSummary, input: FlowStartInput, nowIso: string): FlowSummary {
  if (s.active) return s;
  return {
    ...s,
    active: {
      id: PROVISIONAL_ID,
      label: input.label ?? null,
      taskId: input.taskId ?? null,
      listId: input.listId ?? null,
      eventId: input.eventId ?? null,
      focusMinutes: s.prefs.focusMinutes,
      breakMinutes: s.prefs.breakMinutes,
      startedAt: nowIso,
      pausedAt: null,
      pausedMs: 0,
      endedAt: null,
      minutes: null,
      breakEndsAt: null,
      source: "TIMER",
    },
    breakEndsAt: null,
  };
}

export const optimisticDiscard = (s: FlowSummary): FlowSummary => ({ ...s, active: null, breakEndsAt: null });

export const optimisticSettings = (s: FlowSummary, input: FlowSettingsInput): FlowSummary => ({
  ...s, prefs: { ...s.prefs, focusMinutes: input.focusMinutes, breakMinutes: input.breakMinutes, dailyGoal: input.dailyGoal },
});

export const optimisticPresets = (s: FlowSummary, presets: FlowPreset[]): FlowSummary => ({ ...s, prefs: { ...s.prefs, presets } });

/** After a failed start: forget the provisional session (a real one, from another tab, stays). */
export const dropProvisional = (s: FlowSummary): FlowSummary => (s.active?.id === PROVISIONAL_ID ? { ...s, active: null } : s);

/** Every session control is off while a start/finish/discard is in flight or the session is only provisional. */
export const flowControlsLocked = (s: FlowSummary | null, gateBusy: boolean): boolean => gateBusy || s?.active?.id === PROVISIONAL_ID;
