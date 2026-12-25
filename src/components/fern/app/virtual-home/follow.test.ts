import { describe, expect, it } from "vitest";
import { NEW_HOME } from "@/lib/fern/virtual-home-store";
import { finish, follow, goOn, walk, type Facts, type Home } from "./follow";

const T = Date.parse("2026-12-25T12:00:00Z"), MIN = 60_000, HOUR = 60 * MIN;
const iso = (at: number) => new Date(at).toISOString();
const home = (more: Partial<Home> = {}): Home => ({ ...NEW_HOME, stand: false, settled: T, ...more });
const active = (startedAt: number, more: { id?: string; pausedAt?: number; pausedMs?: number } = {}) =>
  ({ id: more.id ?? "f1", startedAt: iso(startedAt), pausedAt: more.pausedAt ? iso(more.pausedAt) : null, pausedMs: more.pausedMs ?? 0 });
const flow = (session: ReturnType<typeof active> | null, more = {}) => ({ active: session, breakEndsAt: null, last: null, ...more }) as unknown as Facts["flow"];
const facts = (more: Partial<Facts> = {}): Facts => ({ now: T + HOUR, flow: flow(null), inBed: null, items: undefined, ...more });
const film = { use: "tv" as const, item: "v1", since: T };

/** Asks again until nothing changes, as the page does. */
const settle = (h: Home, f: Facts) => {
  for (let i = 0; i < 5; i++) {
    const next = follow(h, f);
    if (next === h) return h;
    h = next;
  }
  throw new Error("It never settles");
};

describe("Flow", () => {
  const running = facts({ flow: flow(active(T + MIN)) });
  it("started anywhere brings the character to the PC, once", () => {
    const at = settle(home(), running);
    expect(at).toMatchObject({ rest: "pc", settled: T + MIN });
    const away = walk(at, T + 5 * MIN);
    expect(settle(away, running)).toBe(away);
  });
  it("does not pull back someone who moved after it started, as on another device", () => {
    const h = home({ settled: T + 2 * MIN });
    expect(settle(h, running)).toBe(h);
  });
  it("leaves the character where it is when it is paused or ends, even by itself", () => {
    const at = settle(home(), running);
    expect(settle(at, facts({ flow: flow(active(T + MIN, { pausedAt: T + 3 * MIN })) }))).toMatchObject({ rest: null, stand: false });
    expect(settle(at, facts())).toMatchObject({ rest: null, stand: false });
    expect(settle(at, facts({ flow: null })).rest).toBe("pc");
  });
  it("brings it back when resumed, even after a walk", () => {
    const paused = settle(settle(home(), running), facts({ flow: flow(active(T + MIN, { pausedAt: T + 3 * MIN })) }));
    const away = walk(paused, T + 10 * MIN);
    expect(settle(away, facts({ flow: flow(active(T + MIN, { pausedMs: 12 * MIN })) }))).toMatchObject({ rest: "pc", settled: T + 15 * MIN });
  });
  it("found paused or on a break, brings it to stand in the office", () => {
    expect(settle(home(), facts({ flow: flow(active(T + MIN, { pausedAt: T + 2 * MIN })) }))).toMatchObject({ rest: null, stand: true });
    const last = { startedAt: iso(T + MIN) };
    expect(settle(home(), facts({ flow: flow(null, { last, breakEndsAt: iso(T + 2 * HOUR) }) }))).toMatchObject({ rest: null, stand: true });
    expect(settle(home(), facts({ flow: flow(null, { last, breakEndsAt: iso(T + 30 * MIN) }) })).stand).toBe(false);
  });
});

describe("bed", () => {
  const asleep = facts({ inBed: iso(T + MIN) });
  it("puts the character to bed until the night is logged or it is noon", () => {
    const at = settle(home(), asleep);
    expect(at).toMatchObject({ rest: "bed", night: true });
    expect(settle(at, { ...asleep, now: T + 11 * HOUR })).toBe(at);
    expect(settle(at, facts({ inBed: undefined }))).toBe(at);
    expect(settle(at, facts())).toMatchObject({ rest: null, night: false });
  });
  it("does not put it back once it got up", () => {
    const up = walk(settle(home(), asleep), T + 2 * MIN);
    expect(settle(up, asleep)).toBe(up);
  });
  it("lets a nap end after 4 hours", () => {
    const nap = home({ rest: "bed" });
    expect(settle(nap, facts({ now: T + 4 * HOUR - 1 }))).toBe(nap);
    expect(settle(nap, facts({ now: T + 4 * HOUR })).rest).toBeNull();
  });
  it("and Flow: the newer one wins, whichever it is", () => {
    expect(settle(home(), facts({ inBed: iso(T + 2 * MIN), flow: flow(active(T + MIN)) })).rest).toBe("bed");
    expect(settle(home(), facts({ inBed: iso(T + MIN), flow: flow(active(T + 2 * MIN)) })).rest).toBe("pc");
  });
});

describe("watching, reading and listening", () => {
  const watching = home({ rest: "tv", doing: film }), open = [{ id: "v1", doneAt: null }];
  it("goes on until the item is finished or deleted in Vault", () => {
    expect(settle(watching, facts({ items: open }))).toBe(watching);
    expect(settle(watching, facts())).toBe(watching);
    for (const items of [[], [{ id: "v1", doneAt: iso(T) }]]) expect(settle(watching, facts({ items }))).toMatchObject({ doing: null, rest: null });
    const music = home({ rest: "deck", doing: { use: "deck", item: null, since: T } });
    expect(settle(music, facts({ items: [] }))).toBe(music);
  });
  it("ends after 4 hours", () => {
    expect(settle(watching, facts({ now: T + 4 * HOUR - 1 }))).toBe(watching);
    expect(settle(watching, facts({ now: T + 4 * HOUR }))).toMatchObject({ doing: null, rest: null });
  });
  it("ends when Flow or bedtime starts, and does not come back afterwards", () => {
    const atWork = settle(watching, facts({ flow: flow(active(T + MIN)) }));
    expect(atWork).toMatchObject({ rest: "pc", doing: null });
    expect(settle(atWork, facts())).toMatchObject({ rest: null, doing: null });
    expect(settle(watching, facts({ inBed: iso(T + MIN) }))).toMatchObject({ rest: "bed", doing: null });
  });
  it("is not ended by a session that was already running", () => {
    expect(settle(watching, facts({ flow: flow(active(T - MIN)) }))).toBe(watching);
  });
  it("goes on after a walk, when you come back to it", () => {
    const away = walk(watching, T + MIN);
    expect(away).toMatchObject({ rest: null, doing: film });
    expect(goOn(away, "tv", false, T + 2 * MIN)).toMatchObject({ rest: "tv", doing: film });
    expect(goOn(away, "chair", false, T + 2 * MIN)).toBe(away);
    expect(finish(away)).toMatchObject({ doing: null, rest: null });
  });
});

it("sits back down at the PC only while a session runs", () => {
  expect(goOn(home(), "pc", true, T).rest).toBe("pc");
  expect(goOn(home(), "pc", false, T).rest).toBeNull();
});

it("changes nothing for every repeat of a held key", () => {
  const on = walk(home({ rest: "pc" }), T + MIN);
  expect(walk(on, T + MIN + 500)).toBe(on);
  expect(walk(on, T + MIN + 1500).settled).toBe(T + MIN + 1500);
});

it("opened days later, everything old is over and nothing old moves the character", () => {
  const now = T + 3 * 24 * HOUR, old = flow(null, { last: { startedAt: iso(T + MIN) }, breakEndsAt: null });
  for (const h of [home({ rest: "pc" }), home({ rest: "bed", night: true }), home({ rest: "bed" }), home({ rest: "tv", doing: film })])
    expect(settle(h, facts({ now, flow: old, items: [{ id: "v1", doneAt: null }] }))).toMatchObject({ rest: null, stand: false, doing: null });
});
