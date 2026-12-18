import { describe, expect, it } from "vitest";
import { toClientEvents } from "./event-view";
import type { ServerEvent } from "@/server/events";

const ev = (o: Partial<ServerEvent>): ServerEvent => ({ id: "e", title: "t", startsAt: "2026-12-07T01:30:00.000Z", endsAt: "2026-12-07T02:30:00.000Z", kind: "MEETING", taskId: null, url: null, repeat: "NONE", repeatUntil: null, timeZone: null, readOnly: false, source: null, imported: false, ...o });

describe("toClientEvents", () => {
  it("uses the user's local day, minutes after midnight and duration", () => {
    expect(toClientEvents([ev({})], "2026-12-07", "Asia/Manila")).toEqual([{ id: "e", title: "t", start: 570, dur: 60, day: 0, kind: "meeting", repeat: "none", anchor: 0 }]);
  });

  it("puts an event that is the next local day in UTC on tomorrow", () => {
    const [e] = toClientEvents([ev({ startsAt: "2026-12-07T20:00:00.000Z", endsAt: "2026-12-07T21:00:00.000Z", kind: "FOCUS" })], "2026-12-07", "Asia/Manila");
    expect(e).toMatchObject({ day: 1, start: 240, kind: "focus" });
  });

  it("cuts an overnight event off at midnight of its first day", () => {
    const [e] = toClientEvents([ev({ startsAt: "2026-12-07T22:00:00.000Z", endsAt: "2026-12-08T02:00:00.000Z" })], "2026-12-07", "UTC");
    expect(e).toMatchObject({ day: 0, start: 1320, dur: 120, fullDur: 240 });
  });
  it("keeps no separate full length when the event fits in its day", () => {
    const [e] = toClientEvents([ev({})], "2026-12-07", "UTC");
    expect(e.fullDur).toBeUndefined();
  });
  it("carries the link and repeat rule through", () => {
    const [e] = toClientEvents([ev({ url: "https://meet.google.com/abc", repeat: "WEEKLY", repeatUntil: "2027-01-31" })], "2026-12-07", "UTC");
    expect(e).toMatchObject({ url: "https://meet.google.com/abc", repeat: "weekly", until: "2027-01-31" });
  });

  it("expands a series into one entry per day, all sharing the series id and anchor", () => {
    const events = toClientEvents([ev({ id: "s", startsAt: "2026-12-01T09:00:00.000Z", endsAt: "2026-12-01T10:00:00.000Z", repeat: "WEEKLY" })], "2026-12-07", "UTC");
    const days = events.filter((e) => e.day >= 0 && e.day <= 14).map((e) => e.day);
    expect(days).toEqual([1, 8]); // Tue 8 Dec and Tue 15 Dec, counted from Mon 7 Dec
    expect(new Set(events.map((e) => e.id))).toEqual(new Set(["s"]));
    expect(events.every((e) => e.anchor === -6)).toBe(true);
  });

  it("only expands inside the calendar window (180 days back, 365 ahead)", () => {
    const events = toClientEvents([ev({ id: "d", startsAt: "2026-12-07T09:00:00.000Z", endsAt: "2026-12-07T09:30:00.000Z", repeat: "DAILY" })], "2026-12-07", "UTC");
    expect(Math.min(...events.map((e) => e.day))).toBe(0);
    expect(Math.max(...events.map((e) => e.day))).toBe(365);
  });

  it("marks read-only imports and names their calendar, and says nothing for ordinary events", () => {
    const [plain] = toClientEvents([ev({})], "2026-12-07", "UTC");
    expect(plain).not.toHaveProperty("readOnly");
    expect(plain).not.toHaveProperty("source");
    const [imp] = toClientEvents([ev({ readOnly: true, source: "GOOGLE" })], "2026-12-07", "UTC");
    expect(imp).toMatchObject({ readOnly: true, source: "google" });
  });
});
