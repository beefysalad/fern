/** What Virtual Home shows beside each onboarding step. Plain data: nothing here draws, or loads the rooms. */
import type { Assistant } from "@/lib/fern/assistant";
import type { OnboardingInput } from "@/lib/fern/onboarding";
import { starterTasks } from "@/lib/fern/starter";
import { lightAt, PLAIN_DAY, type Day } from "../app/virtual-home/day";
import type { RoomId } from "../app/virtual-home/map";
import type { MateState } from "../app/virtual-home/mates";
import type { StepId } from "./flow-state";

type Spot = readonly [x: number, y: number];
export type Scene = { whole: boolean; inBed: boolean; /** Where the character walks to, if anywhere. */ spot: Spot | null; day: Day; mates: MateState[] };

export const bedtime = ({ wakeMinutes, sleepNeedMinutes }: Pick<OnboardingInput, "wakeMinutes" | "sleepNeedMinutes">) => (wakeMinutes - sleepNeedMinutes + 1440) % 1440;

const SPOTS: Partial<Record<StepId, Spot>> = { you: [108, 126], life: [292, 108], tour: [296, 236], assistant: [264, 116] };
const before = (step: StepId) => step === "welcome" || step === "you";

export function sceneFor(step: StepId, draft: OnboardingInput, assistant: Assistant | null): Scene {
  const light = step === "rhythm" ? lightAt(bedtime(draft)) : step === "tour" ? lightAt(draft.wakeMinutes) : "day";
  return {
    whole: step === "welcome" || step === "tour",
    inBed: step === "rhythm",
    spot: SPOTS[step] ?? null,
    // Nobody has earned anything yet. The envelope is there on the tour, because the tour tells what it means.
    day: { ...PLAIN_DAY, light, board: before(step) ? [] : starterTasks(draft.useFor).map(() => false), mail: step === "tour", books: 0 },
    mates: step === "assistant" && assistant ? [{ desk: "left", look: assistant, busy: true }] : [],
  };
}

/** The rooms, what they are for, and the pages they go with. */
export const TOUR: readonly { id: RoomId; name: string; does: string; pages: string; spot: Spot }[] = [
  { id: "bedroom", name: "Bedroom", does: "Go to bed here and Fern notes the time.", pages: "Sleep", spot: [76, 108] },
  { id: "office", name: "Office", does: "Focus at the PC. The whiteboard shows today's work.", pages: "Flow, Tasks, Projects", spot: [292, 108] },
  { id: "gym", name: "Gym", does: "Tick off today's habits on the treadmill.", pages: "Habits", spot: [440, 356] },
  { id: "lounge", name: "Lounge", does: "Pick something you saved to watch.", pages: "Vault", spot: [116, 348] },
  { id: "library", name: "Library", does: "Sit down with an article. Finished ones fill the shelf.", pages: "Vault", spot: [296, 380] },
  { id: "music", name: "Music room", does: "Open Spotify from the music deck.", pages: "Spotify", spot: [488, 88] },
  { id: "hall", name: "Hallway", does: "An envelope on the table means a bill is due.", pages: "Money", spot: [458, 226] },
];
