import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriorityMark, TicketId, TypeMark } from "./ticket-bits";

describe("ticket marks", () => {
  it("names each type and colors all but chores", () => {
    const marks = (["BUG", "FEATURE", "IDEA", "CHORE", "EPIC"] as const).map((type) => renderToStaticMarkup(createElement(TypeMark, { type })));
    expect(marks).toEqual([
      '<span class="tg bad">Bug</span>',
      '<span class="tg acc">Feature</span>',
      '<span class="tg warn">Idea</span>',
      '<span class="tg">Chore</span>',
      '<span class="tg acc">Epic</span>',
    ]);
  });

  it("writes the id as KEY-number", () => {
    expect(renderToStaticMarkup(createElement(TicketId, { ticket: { key: "FERN", number: 12 } }))).toBe('<span class="pj-id">FERN-12</span>');
  });

  it("shows a priority only when one is set", () => {
    expect(renderToStaticMarkup(createElement(PriorityMark, { priority: null }))).toBe("");
    expect(renderToStaticMarkup(createElement(PriorityMark, { priority: "HIGH" }))).toBe('<span class="tg">High</span>');
    expect(renderToStaticMarkup(createElement(PriorityMark, { priority: "URGENT" }))).toBe('<span class="tg bad">Urgent</span>');
  });
});
