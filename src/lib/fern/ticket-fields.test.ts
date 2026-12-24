import { describe, expect, it } from "vitest";
import { blockerOptions, FIELDS, isSet, readField, typedField } from "./ticket-fields";
import { ticketPatchSchema, type TicketCard, type TicketFields } from "./tickets";

const none: TicketFields = {
  priority: null, prUrl: null, branch: null, dueDate: null, size: null, labels: [], blockedBy: null, shipsIn: null, environment: null, pageId: null, linkUrl: null,
};
const card = (number: number, over: Partial<TicketCard> = {}): TicketCard => ({
  ...none, id: "t" + number, key: "FERN", number, title: "Ticket " + number, status: "NEXT", type: "BUG", leftOff: "", showOnToday: false,
  doneAt: null, createdAt: "2026-12-24T00:00:00.000Z", steps: null, waitsOn: null, ...over,
});

describe("optional fields", () => {
  it("are the ten of the design, all accepted by the ticket's rules", () => {
    expect(FIELDS.map((f) => f.label)).toEqual(["GitHub PR", "Branch", "Due date", "Size", "Labels", "Blocked by", "Ships in", "Where it happens", "Fern page", "Other link"]);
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

describe("blockerOptions", () => {
  it("lists the other open tickets, and keeps the one that is set even when it is done or gone", () => {
    const tickets = [card(1), card(2), card(3, { status: "DONE" })];
    expect(blockerOptions(tickets, { key: "FERN", number: 1 }, null)).toEqual([{ value: 2, label: "FERN-2 Ticket 2" }]);
    expect(blockerOptions(tickets, { key: "FERN", number: 1 }, 3)).toEqual([{ value: 3, label: "FERN-3 Ticket 3 (done)" }, { value: 2, label: "FERN-2 Ticket 2" }]);
    expect(blockerOptions([], { key: "FERN" }, 9)).toEqual([{ value: 9, label: "FERN-9" }]);
  });
});
