import { describe, expect, it } from "vitest";
import { expandOccurrences } from "@/lib/fern/recurrence";
import { fromGoogleEvent, toGoogleEvent, type GoogleEvent } from "./google-map";

const g = (o: Partial<GoogleEvent> = {}): GoogleEvent => ({
  id: "g1",
  etag: '"e1"',
  updated: "2026-12-01T10:00:00.000Z",
  summary: "Standup",
  start: { dateTime: "2026-12-07T09:00:00+08:00", timeZone: "Asia/Manila" },
  end: { dateTime: "2026-12-07T09:30:00+08:00", timeZone: "Asia/Manila" },
  ...o,
});
const upsert = (e: GoogleEvent, tz = "Asia/Manila") => {
  const r = fromGoogleEvent(e, tz);
  if (r.type !== "upsert") throw new Error("expected an upsert, got " + r.type);
  return r.event;
};

describe("fromGoogleEvent", () => {
  it("converts a timed event to instants", () => {
    expect(upsert(g())).toEqual({
      externalId: "g1",
      etag: '"e1"',
      updatedAt: "2026-12-01T10:00:00.000Z",
      title: "Standup",
      startsAt: "2026-12-07T01:00:00.000Z",
      endsAt: "2026-12-07T01:30:00.000Z",
      url: null,
      repeat: "NONE",
      repeatUntil: null,
      readOnly: false,
      timeZone: null,
    });
  });

  it("skips all-day events", () => {
    expect(fromGoogleEvent(g({ start: { date: "2026-12-07" }, end: { date: "2026-12-08" } }), "UTC")).toEqual({ type: "skip" });
  });

  it("reports a cancelled event as a deletion", () => {
    expect(fromGoogleEvent({ id: "g1", status: "cancelled" }, "UTC")).toEqual({ type: "delete", id: "g1" });
  });

  it("skips a changed single occurrence of a series, even a cancelled one, so the series survives", () => {
    expect(fromGoogleEvent(g({ recurringEventId: "series1" }), "UTC")).toEqual({ type: "skip" });
    expect(fromGoogleEvent({ id: "g1_20261214", status: "cancelled", recurringEventId: "series1" }, "UTC")).toEqual({ type: "skip" });
  });

  it("gives an untitled event a title", () => {
    expect(upsert(g({ summary: undefined })).title).toBe("(No title)");
    expect(upsert(g({ summary: "   " })).title).toBe("(No title)");
  });

  it("takes the meeting link from hangoutLink, then conference data, then location, then description", () => {
    expect(upsert(g({ hangoutLink: "https://meet.google.com/abc", location: "https://other.example.com" })).url).toBe("https://meet.google.com/abc");
    const conf = { entryPoints: [{ entryPointType: "phone", uri: "tel:+1555" }, { entryPointType: "video", uri: "https://teams.microsoft.com/l/meetup-join/x" }] };
    expect(upsert(g({ conferenceData: conf, location: "https://other.example.com" })).url).toBe("https://teams.microsoft.com/l/meetup-join/x");
    expect(upsert(g({ location: "Join at https://zoom.us/j/123 now" })).url).toBe("https://zoom.us/j/123");
    expect(upsert(g({ description: "Agenda\nhttps://zoom.us/j/999" })).url).toBe("https://zoom.us/j/999");
  });

  it("ignores a location that is not a link and links that are not http(s)", () => {
    expect(upsert(g({ location: "Room 4B" })).url).toBeNull();
    expect(upsert(g({ location: "javascript:alert(1)", description: "see ftp://files.example.com/x" })).url).toBeNull();
  });

  it.each([
    ["RRULE:FREQ=DAILY", "DAILY", null],
    ["RRULE:FREQ=WEEKLY", "WEEKLY", null],
    ["RRULE:FREQ=WEEKLY;BYDAY=MO", "WEEKLY", null], // 2026-12-07 is a Monday
    ["RRULE:FREQ=WEEKLY;BYDAY=FR,MO,TU,WE,TH", "WEEKDAYS", null],
    ["RRULE:FREQ=MONTHLY", "MONTHLY", null],
    ["RRULE:FREQ=MONTHLY;BYMONTHDAY=7", "MONTHLY", null],
    ["RRULE:FREQ=DAILY;INTERVAL=1", "DAILY", null],
    ["RRULE:FREQ=WEEKLY;UNTIL=20270131T155959Z", "WEEKLY", "2027-01-31"], // 23:59:59 on the 31st in Manila
    ["RRULE:FREQ=DAILY;UNTIL=20270131", "DAILY", "2027-01-31"],
  ])("maps %s", (rule, repeat, until) => {
    expect(upsert(g({ recurrence: [rule] }))).toMatchObject({ repeat, repeatUntil: until, readOnly: false });
  });

  it.each([
    "RRULE:FREQ=WEEKLY;INTERVAL=2",
    "RRULE:FREQ=DAILY;COUNT=5",
    "RRULE:FREQ=WEEKLY;BYDAY=TU", // not the start's weekday
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
    "RRULE:FREQ=MONTHLY;BYDAY=1MO",
    "RRULE:FREQ=MONTHLY;BYMONTHDAY=15",
    "RRULE:FREQ=YEARLY",
  ])("marks %s read-only without inventing a repeat", (rule) => {
    expect(upsert(g({ recurrence: [rule] }))).toMatchObject({ repeat: "NONE", repeatUntil: null, readOnly: true });
  });

  it("marks a series with excluded dates read-only", () => {
    expect(upsert(g({ recurrence: ["RRULE:FREQ=DAILY", "EXDATE;TZID=Asia/Manila:20261210T090000"] })).readOnly).toBe(true);
  });
});

describe("toGoogleEvent", () => {
  const push = { title: "Standup", startsAt: "2026-12-07T01:00:00.000Z", endsAt: "2026-12-07T01:30:00.000Z", url: null, repeat: "NONE" as const, repeatUntil: null };

  it("writes local wall-clock times with the zone, so a series keeps its time across daylight saving", () => {
    const body = toGoogleEvent({ ...push, startsAt: "2026-03-09T13:00:00.000Z", endsAt: "2026-03-09T14:00:00.000Z" }, "America/New_York");
    expect(body).toMatchObject({ summary: "Standup", start: { dateTime: "2026-03-09T09:00:00", timeZone: "America/New_York" }, end: { dateTime: "2026-03-09T10:00:00", timeZone: "America/New_York" } });
  });

  it("writes the link as the location and nothing when there is none", () => {
    expect(toGoogleEvent({ ...push, url: "https://meet.google.com/abc" }, "UTC")).toMatchObject({ location: "https://meet.google.com/abc" });
    expect(toGoogleEvent(push, "UTC")).not.toHaveProperty("location");
  });

  it.each([
    ["DAILY", null, ["RRULE:FREQ=DAILY"]],
    ["WEEKLY", null, ["RRULE:FREQ=WEEKLY"]],
    ["WEEKDAYS", null, ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"]],
    ["MONTHLY", null, ["RRULE:FREQ=MONTHLY"]],
    ["WEEKLY", "2027-01-31", ["RRULE:FREQ=WEEKLY;UNTIL=20270131T155900Z"]], // 23:59 on the 31st in Manila
    ["NONE", null, []],
  ] as const)("writes %s until %s", (repeat, until, recurrence) => {
    expect(toGoogleEvent({ ...push, repeat, repeatUntil: until }, "Asia/Manila").recurrence).toEqual(recurrence);
  });

  it("writes only title and instants when patching an event that came from Google", () => {
    const body = toGoogleEvent({ ...push, url: "https://meet.google.com/abc", repeat: "WEEKLY" }, "Asia/Manila", { patchOfImported: true });
    expect(body).toEqual({ summary: "Standup", start: { dateTime: "2026-12-07T01:00:00.000Z" }, end: { dateTime: "2026-12-07T01:30:00.000Z" } });
  });

  it("round-trips through fromGoogleEvent", () => {
    const e = { ...push, url: "https://zoom.us/j/1", repeat: "WEEKDAYS" as const, repeatUntil: "2027-01-31" };
    const body = toGoogleEvent(e, "Asia/Manila");
    // Google answers with offsets; emulate that for the wall-clock times we sent.
    const back = upsert({ ...body, id: "g9", etag: '"e2"', updated: "2026-12-02T00:00:00.000Z", start: { dateTime: "2026-12-07T09:00:00+08:00" }, end: { dateTime: "2026-12-07T09:30:00+08:00" } } as GoogleEvent);
    expect(back).toMatchObject({ title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, url: e.url, repeat: e.repeat, repeatUntil: e.repeatUntil, readOnly: false });
  });
});

describe("imported series keep their own time zone", () => {
  // A Monday 09:00 New York meeting, seen by someone in Singapore. New York moves its clocks on 2026-03-08.
  const ny = g({
    start: { dateTime: "2026-03-02T09:00:00-05:00", timeZone: "America/New_York" },
    end: { dateTime: "2026-03-02T10:00:00-05:00", timeZone: "America/New_York" },
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260324T035959Z"],
  });

  it("stores the zone of a repeating event, and none for a single one", () => {
    expect(upsert(ny, "Asia/Singapore")).toMatchObject({ repeat: "WEEKLY", timeZone: "America/New_York" });
    expect(upsert(g(), "Asia/Singapore").timeZone).toBeNull();
    expect(upsert(g({ ...ny, start: { ...ny.start, timeZone: "Not/AZone" } }), "Asia/Singapore").timeZone).toBeNull();
  });

  it("keeps 09:00 New York time across New York's clock change, wherever the viewer is", () => {
    const e = upsert(ny, "Asia/Singapore");
    const range = { from: new Date("2026-03-01T00:00:00Z"), to: new Date("2026-04-01T00:00:00Z") };
    const starts = expandOccurrences(e, range, "Asia/Singapore").map((o) => o.startsAt);
    // EST (UTC-5) before the change, EDT (UTC-4) after; UNTIL is Monday 23 March, end of day in New York.
    expect(starts).toEqual(["2026-03-02T14:00:00.000Z", "2026-03-09T13:00:00.000Z", "2026-03-16T13:00:00.000Z", "2026-03-23T13:00:00.000Z"]);
  });

  it("reads the repeat end day in the series' zone", () => {
    expect(upsert(ny, "Asia/Singapore").repeatUntil).toBe("2026-03-23");
  });
});
