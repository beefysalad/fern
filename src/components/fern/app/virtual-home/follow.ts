/** Decides what the character does from what the person did in Fern. The newest thing wins, and each thing counts only once. */
import type { SavedHome } from "@/lib/fern/virtual-home-store";
import type { VaultItemView } from "@/lib/fern/vault";
import type { FlowSummary } from "@/server/flow";

export type Home = Omit<SavedHome, "place"> & {
  /** On its way to stand in the office, for a session that is paused or on a break. */
  stand: boolean;
};
export type Facts = {
  /** Now, on the server's clock like every time here. */
  now: number;
  /** Null until it has been read. */
  flow: Pick<FlowSummary, "active" | "breakEndsAt" | "last"> | null;
  /** When the person went to bed, null when they are up, undefined until it has been read. */
  inBed: string | null | undefined;
  /** Undefined until Vault has been read. */
  items: readonly Pick<VaultItemView, "id" | "doneAt">[] | undefined;
};

const LONGEST = 4 * 3_600_000;

/** When the session was started or last resumed, and whether it runs. Fern does not store when it was resumed, but a pause seen before tells. */
function session({ flow, now }: Facts, pause: Home["pause"]): { at: number; running: boolean } | null {
  if (!flow) return null;
  const { active, breakEndsAt, last } = flow;
  if (active) {
    const started = Date.parse(active.startedAt);
    if (active.pausedAt) return { at: started, running: false };
    return { at: pause?.id === active.id && active.pausedMs > pause.ms ? pause.at + active.pausedMs - pause.ms : started + active.pausedMs, running: true };
  }
  return breakEndsAt && last && Date.parse(breakEndsAt) > now ? { at: Date.parse(last.startedAt), running: false } : null;
}

/** The next state, or the same object when nothing changed. */
export function follow(home: Home, facts: Facts): Home {
  const { now, flow, inBed, items } = facts;
  let next = home;
  const set = (change: Partial<Home>) => { next = { ...next, ...change }; };

  const work = session(facts, home.pause), bed = inBed ? Date.parse(inBed) : 0;
  if (Math.max(work?.at ?? 0, bed) > home.settled) {
    if (work && work.at >= bed) set({ settled: work.at, rest: work.running ? "pc" : null, stand: !work.running, night: false, doing: null });
    else set({ settled: bed, rest: "bed", stand: false, night: true, doing: null });
  }

  const active = flow?.active;
  if (active?.pausedAt) {
    const at = Date.parse(active.pausedAt), { pause } = home;
    if (pause?.id !== active.id || pause.at !== at || pause.ms !== active.pausedMs) set({ pause: { id: active.id, at, ms: active.pausedMs } });
  }

  // What is over: the character gets up and stays where it is.
  if (next.rest === "pc" && flow && (!active || active.pausedAt)) set({ rest: null });
  if (next.rest === "bed") {
    if (inBed && !next.night) set({ night: true });
    if (next.night ? inBed === null : now - next.settled >= LONGEST) set({ rest: null, night: false });
  }
  const { doing } = next;
  if (doing && (now - doing.since >= LONGEST || (doing.item !== null && !!items && !items.some((i) => i.id === doing.item && i.doneAt === null)))) set(finish(next));
  return next;
}

/** Done watching, reading or listening. */
export const finish = (home: Home): Home => ({ ...home, doing: null, rest: home.rest === home.doing?.use ? null : home.rest });
/** The person moved the character. What it was watching goes on, and can be sat down to again. */
export const walk = (home: Home, now: number): Home =>
  // A held key says so many times a second.
  home.rest === null && !home.stand && now - home.settled < 1000 ? home : { ...home, settled: now, rest: null, stand: false, night: false };
/** The person used something. Back at what it was doing, the character goes on with it. */
export const goOn = (home: Home, id: string, running: boolean, now: number): Home =>
  id === "pc" && running ? { ...home, rest: "pc", settled: now } : home.doing?.use === id ? { ...home, rest: home.doing.use, settled: now } : home;
