import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TicketCard } from "@/lib/fern/tickets";
import { OpenTicketRows, ShowOnToday, TicketGroup } from "./today-tickets";

const ticket = { id: "t12", key: "FERN", number: 12, title: "Undo gets stuck", leftOff: "Try the stack first" } as TicketCard;
const onDone = () => {};

describe("tickets on Today", () => {
  it("shows the id, the linked title, the left off note and a named check button", () => {
    const html = renderToStaticMarkup(createElement(TicketGroup, { tickets: [ticket], onDone }));
    expect(html).toContain("Tickets · 1");
    expect(html).toContain('<span class="pj-id">FERN-12</span>');
    expect(html).toContain('href="/projects/FERN/12"');
    expect(html).toContain("Try the stack first");
    expect(html).toContain('aria-label="Mark FERN-12 done"');
    const labelled = /aria-labelledby="([^"]+)"/.exec(html)![1];
    expect(html).toContain(`id="${labelled}"`);
  });

  it("offers only Done under Still open", () => {
    const html = renderToStaticMarkup(createElement(OpenTicketRows, { tickets: [ticket], onDone }));
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(">Done</button>");
    expect(html).not.toContain("Tomorrow");
  });
});

describe("Show on Today", () => {
  const draw = (status: "NEXT" | "DONE", on: boolean) => renderToStaticMarkup(createElement(ShowOnToday, { status, on, onChange: () => {} }));

  it("is a labelled switch", () => {
    const html = draw("NEXT", true);
    const id = /<label for="([^"]+)">Show on Today<\/label>/.exec(html)![1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toMatch(/role="switch" aria-checked="true"/);
    expect(draw("NEXT", false)).toMatch(/role="switch" aria-checked="false"/);
  });

  it("is not offered for a finished ticket, which is never on Today", () => {
    expect(draw("DONE", false)).toBe("");
  });
});
