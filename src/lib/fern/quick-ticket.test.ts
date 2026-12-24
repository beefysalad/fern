import { describe, expect, it } from "vitest";
import { parseQuickTicket } from "./quick-ticket";

const projects = [
  { key: "FERN", id: "p-FERN", name: "Fern" },
  { key: "TRIP", id: "p-TRIP", name: "Travel App" },
  { key: "WEB", id: "p-WEB", name: "Trip" },
];
const parse = (text: string) => parseQuickTicket(text, projects);

describe("parseQuickTicket", () => {
  it("reads the project, type and title, leaving dates in the title", () => {
    expect(parse("fern bug: crash tomorrow 6pm")).toEqual({ key: "FERN", projectId: "p-FERN", projectName: "Fern", type: "BUG", title: "crash tomorrow 6pm" });
  });
  it("matches the full name in any case", () => {
    expect(parse("Travel App idea: maps")).toEqual({ key: "TRIP", projectId: "p-TRIP", projectName: "Travel App", type: "IDEA", title: "maps" });
    expect(parse("TRAVEL APP Feature: maps")?.type).toBe("FEATURE");
  });
  it("takes the key before a name spelled the same", () => {
    expect(parse("trip BUG:x")).toEqual({ key: "TRIP", projectId: "p-TRIP", projectName: "Travel App", type: "BUG", title: "x" });
  });
  it("trims only the ends of the title", () => {
    expect(parse("  fern chore:   Fix  the Thing: again  ")?.title).toBe("Fix  the Thing: again");
  });
  it.each([
    "fern watering tomorrow", "bug: x", "fern bug:", "fern bug:   ", "travel bug: x", "fern task: x", "fern bug x", "fernbug: x",
    "fern bugs: x", "add fern bug: x", "old bug: x", "",
  ])("is null for %j", (line) => {
    expect(parse(line)).toBeNull();
  });
  it("is null for a project that is not offered, as a parked one is not", () => {
    expect(parseQuickTicket("fern bug: x", projects.slice(1))).toBeNull();
  });
  it("is null for a title over 200 characters", () => {
    expect(parse(`fern bug: ${"a".repeat(200)}`)?.title).toHaveLength(200);
    expect(parse(`fern bug: ${"a".repeat(201)}`)).toBeNull();
  });
});
