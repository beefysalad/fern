/** Where the assistants are: typing at their desk, or resting and strolling around the office. */
import type { HelperKind } from "@/lib/fern/helpers";
import { findPath, step, type Point, type Walker } from "./walk";

export type Desk = "left" | "right";
export type MateState = { desk: Desk; look: HelperKind; busy: boolean };
export type Mate = Walker & MateState;

/** Where each one sits, and where it stands when it has nothing to do. */
export const SEATS: Record<Desk, Point> = { left: [236, 92], right: [348, 92] };
export const HOMES: Record<Desk, Point> = { left: [228, 116], right: [340, 124] };
/** Where a stroll can lead. */
export const STROLLS: readonly Point[] = [[228, 116], [252, 108], [268, 148], [300, 148], [324, 108], [340, 124], [372, 100]];

/** The assistants now, from the ones before. Someone new, or anyone when there should be less motion, is there at once. */
export function matesNow(before: readonly Mate[], states: readonly MateState[], calm: boolean): Mate[] {
  return states.map((state) => {
    const old = before.find((m) => m.desk === state.desk && m.look === state.look), to = state.busy ? SEATS[state.desk] : HOMES[state.desk];
    if (!old || (calm && old.busy !== state.busy)) return { ...state, x: to[0], y: to[1], facing: state.busy ? "up" : "down", moving: false, path: [] };
    if (old.busy === state.busy) return old;
    return { ...old, ...state, path: findPath([old.x, old.y], to) };
  });
}

/** Sends one of those with nothing to do for a stroll. `random` is from 0 up to 1. */
export function stroll(mates: readonly Mate[], random: () => number): void {
  const free = mates.filter((m) => !m.busy && !m.path.length);
  const mate = free[Math.floor(random() * free.length)];
  if (mate) mate.path = findPath([mate.x, mate.y], STROLLS[Math.floor(random() * STROLLS.length)]);
}

const NO_KEYS = new Set<never>();
/** Moves them all. Those with nothing to do take their time. Says whether anyone is still on the way. */
export function stepMates(mates: readonly Mate[], dt: number): boolean {
  for (const mate of mates) {
    const walked = mate.path.length > 0;
    step(mate, NO_KEYS, mate.busy ? dt : dt * 0.45);
    if (walked && !mate.path.length) mate.facing = mate.busy ? "up" : "down";
  }
  return mates.some((m) => m.path.length || m.moving);
}

export const isTyping = (mate: Mate): boolean => mate.busy && !mate.path.length;
/** Who a click at this point is on. */
export const mateAt = (mates: readonly Mate[], x: number, y: number): Mate | undefined => mates.find((m) => Math.abs(x - m.x) <= 8 && y <= m.y && y >= m.y - 27);
