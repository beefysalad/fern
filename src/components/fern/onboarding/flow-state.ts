import type { OnboardingInput } from "@/lib/fern/onboarding";

export const STEPS = ["welcome", "name", "card", "coming", "world"] as const;
export type StepId = (typeof STEPS)[number];
export const NAME_ERROR = "Tell us what to call you.";
export const NAME_TOO_LONG = "Keep your name under 80 characters.";
export const NAME_MAX = 80;

export type FlowState = { step: StepId; dir: 1 | -1; draft: OnboardingInput; error: string | null };
export type FlowAction =
  | { type: "set"; patch: Partial<OnboardingInput> }
  | { type: "next" }
  | { type: "back" }
  | { type: "skip" };

export function initialState(name: string): FlowState {
  return { step: "welcome", dir: 1, draft: { name, accent: "violet", avatar: "leaf", comingFrom: null, useFor: [] }, error: null };
}

const index = (s: StepId) => STEPS.indexOf(s);

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case "set":
      return { ...state, draft: { ...state.draft, ...action.patch }, error: null };
    case "next": {
      if (state.step === "name") {
        const name = state.draft.name.trim();
        if (!name) return { ...state, error: NAME_ERROR };
        if (name.length > NAME_MAX) return { ...state, error: NAME_TOO_LONG };
      }
      const next = STEPS[Math.min(index(state.step) + 1, STEPS.length - 1)];
      return { ...state, step: next, dir: 1, error: null };
    }
    case "back": {
      const prev = STEPS[Math.max(index(state.step) - 1, 0)];
      return prev === state.step ? state : { ...state, step: prev, dir: -1, error: null };
    }
    case "skip":
      if (state.step !== "coming") return state;
      return { ...state, step: "world", dir: 1, draft: { ...state.draft, comingFrom: null }, error: null };
  }
}
