import { USUAL_LOOK } from "@/lib/fern/home-look";
import { DEFAULT_SLEEP_NEED_MINUTES, DEFAULT_WAKE_MINUTES, type OnboardingInput } from "@/lib/fern/onboarding";

/** On a computer the steps walk through Virtual Home. A phone has no Virtual Home, so it gets a shorter list. */
const COMPUTER = ["welcome", "you", "life", "rhythm", "tour", "assistant"] as const;
const PHONE = ["welcome", "life", "rhythm", "pages"] as const;
export type StepId = (typeof COMPUTER)[number] | (typeof PHONE)[number];
export const stepsFor = (wide: boolean): readonly StepId[] => (wide ? COMPUTER : PHONE);
/** The closest step on the other list, for a window that is made narrower or wider halfway. */
const NEAR: Partial<Record<StepId, StepId>> = { you: "life", tour: "pages", assistant: "pages", pages: "tour" };
export const landOn = (step: StepId, wide: boolean): StepId => (stepsFor(wide).includes(step) ? step : NEAR[step]!);

export const NAME_ERROR = "Tell us what to call you.";
export const NAME_TOO_LONG = "Keep your name under 80 characters.";
export const NAME_MAX = 80;

export type FlowState = { step: StepId; dir: 1 | -1; draft: OnboardingInput; error: string | null };
export type FlowAction =
  | { type: "set"; patch: Partial<OnboardingInput> }
  /** `from` is the step it was pressed on. One that is already sliding away can still get a second Enter, which must do nothing. */
  | { type: "next" | "back"; wide: boolean; from?: StepId };

export function initialState(name: string): FlowState {
  return { step: "welcome", dir: 1, draft: { name, accent: "violet", useFor: [], timeZone: "", wakeMinutes: DEFAULT_WAKE_MINUTES, sleepNeedMinutes: DEFAULT_SLEEP_NEED_MINUTES }, error: null };
}

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  if (action.type === "set") return { ...state, draft: { ...state.draft, ...action.patch }, error: null };
  const steps = stepsFor(action.wide), step = landOn(state.step, action.wide), at = steps.indexOf(step);
  if (action.from && action.from !== step) return state;
  if (action.type === "back") return at === 0 ? state : { ...state, step: steps[at - 1], dir: -1, error: null };
  if (step === "welcome") {
    const name = state.draft.name.trim();
    if (!name) return { ...state, error: NAME_ERROR };
    if (name.length > NAME_MAX) return { ...state, error: NAME_TOO_LONG };
  }
  // Going on from the character is choosing it, so Virtual Home does not ask again.
  const draft = step === "you" ? { ...state.draft, homeLook: state.draft.homeLook ?? USUAL_LOOK } : state.draft;
  return { ...state, draft, step: steps[Math.min(at + 1, steps.length - 1)], dir: 1, error: null };
}
