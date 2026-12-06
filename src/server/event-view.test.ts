import { describe, expect, it } from "vitest";
import { toClientEvents } from "./event-view";
import type { ServerEvent } from "./events";

const ev = (o: Partial<ServerEvent>): ServerEvent => ({ id: "e", title: "t", startsAt: "2026-12-07T01:30:00.000Z", endsAt: "2026-12-07T02:30:00.000Z", kind: "MEETING", taskId: null, ...o });

describe("toClientEvents", () => {
  it("uses the user's local day, minutes after midnight and duration", () => {
    expect(toClientEvents([ev({})], "2026-12-07", "Asia/Manila")).toEqual([{ id: "e", title: "t", start: 570, dur: 60, day: 0, kind: "meeting" }]);
  });

  it("puts an event that is the next local day in UTC on tomorrow", () => {
    const [e] = toClientEvents([ev({ startsAt: "2026-12-07T20:00:00.000Z", endsAt: "2026-12-07T21:00:00.000Z", kind: "FOCUS" })], "2026-12-07", "Asia/Manila");
    expect(e).toMatchObject({ day: 1, start: 240, kind: "focus" });
  });

  it("cuts an overnight event off at midnight of its first day", () => {
    const [e] = toClientEvents([ev({ startsAt: "2026-12-07T22:00:00.000Z", endsAt: "2026-12-08T02:00:00.000Z" })], "2026-12-07", "UTC");
    expect(e).toMatchObject({ day: 0, start: 1320, dur: 120 });
  });
});
