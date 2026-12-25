import { describe, expect, it } from "vitest";
import { linkOptions, FIELDS, isSet, readField, typedField } from "./ticket-fields";
import { ticketPatchSchema, type TicketCard, type TicketFields } from "./tickets";

const none: TicketFields = {
  priority: null, prUrl: null, branch: null, dueDate: null, size: null, labels: [], blockedBy: [], relatesTo: [], parent: null, startDate: null, issueUrl: null, shipsIn: null, environment: null, pageId: null, linkUrl: null,
};
const card = (number: number, over: Partial<TicketCard> = {}): TicketCard => ({
  ...none, id: "t" + number, key: "FERN", number, title: "Ticket " + number, status: "NEXT", type: "BUG", leftOff: "", showOnToday: false,
  doneAt: null, createdAt: "2026-12-24T00:00:00.000Z", steps: null, waitsOn: [], wontDo: false, color: null, ...over,
});

describe("optional fields", () => {
  it("are those of the design, all accepted by the ticket's rules", () => {
    expect(FIELDS.map((f) => f.label)).toEqual(["Size", "Epic or parent", "Labels", "Start date", "Due date", "Version", "Environment", "Branch", "Pull request", "GitHub issue", "Fern page", "Other link", "Blocked by", "Relates to"]);
    for (const { key } of FIELDS) expect(ticketPatchSchema.safeParse({ [key]: none[key] }).success, key).toBe(true);
  });

  it("count as added only with a value", () => {
    expect(FIELDS.filter((f) => isSet(none, f.key))).toEqual([]);
    expect(isSet({ labels: ["ui"] }, "labels")).toBe(true);
    expect(isSet({ branch: "x" }, "branch")).toBe(true);
    expect(isSet({}, "labels")).toBe(false);
  });

  it("are read from what was typed, or say what is wrong", () => {
    expect(readField("labels", "mobile, sync,, mobile ")).toEqual({ ok: true, value: ["mobile", "sync"] });
    expect(readField("branch", "  fix/undo ")).toEqual({ ok: true, value: "fix/undo" });
    expect(readField("branch", " ")).toEqual({ ok: true, value: null });
    expect(readField("linkUrl", "fern.test")).toEqual({ ok: false, message: "A link must start with http:// or https://" });
    expect(readField("prUrl", "https://github.com/you/fern")).toMatchObject({ ok: false });
  });

  it("show as text", () => {
    expect(typedField({ labels: ["mobile", "sync"] }, "labels")).toBe("mobile, sync");
    expect(typedField({ branch: null }, "branch")).toBe("");
  });
});

describe("linkOptions", () => {
  it("lists the other open tickets, and keeps the ones already chosen even when they are done or gone", () => {
    const tickets = [card(1), card(2), card(3, { status: "DONE" })];
    const two = { value: 2, label: "FERN-2 Ticket 2", done: false };
    expect(linkOptions(tickets, { key: "FERN", number: 1 }, [])).toEqual([two]);
    expect(linkOptions(tickets, { key: "FERN", number: 1 }, [2, 3])).toEqual([two, { value: 3, label: "FERN-3 Ticket 3", done: true }]);
    expect(linkOptions([], { key: "FERN" }, [9])).toEqual([{ value: 9, label: "FERN-9", done: false }]);
  });
});
