import { describe, expect, it } from "vitest";
import { barOf, scaleOf, timelineLanes } from "./timeline";
import { diffDays } from "./dates";
import type { TicketCard } from "./tickets";

const today = "2026-12-25";
const width = (s: { days: number; px: number }) => s.days * s.px;

describe("the scale", () => {
  it("counts in weeks from a Monday, for at least twelve weeks", () => {
    const scale = scaleOf([], today);
    expect(scale).toMatchObject({ from: "2026-12-14", days: 84, px: 12 });
    expect(scale.ticks.slice(0, 4).map((t) => t.label)).toEqual(["Dec 14", "Dec 21", "Dec 28", "Jan 4 2027"]);
    expect(scale.ticks.map((t) => t.x).slice(0, 3)).toEqual([0, 84, 168]);
  });
  it("counts in months, then in quarters, when there is more to show", () => {
    const months = scaleOf(["2026-10-10", "2027-08-15"], today);
    expect(months.from).toBe("2026-10-01");
    expect(months.ticks.slice(0, 4).map((t) => t.label)).toEqual(["Oct", "Nov", "Dec", "Jan 2027"]);
    const quarters = scaleOf(["2025-05-10", "2028-02-15"], today);
    expect(quarters.from).toBe("2025-04-01");
    expect(quarters.ticks.slice(0, 4).map((t) => t.label)).toEqual(["Apr", "Jul", "Oct", "Jan 2026"]);
  });
  it("does not follow a date that is centuries away", () => {
    const scale = scaleOf(["0001-01-01", "9999-12-31"], today);
    expect(scale.days).toBeLessThan(2100);
    for (const day of ["0001-01-01", "9999-12-31"]) {
      const bar = barOf({ startDate: null, dueDate: day }, scale)!;
      expect(bar.left).toBeGreaterThanOrEqual(0);
      expect(bar.left + bar.width).toBeLessThanOrEqual(width(scale));
    }
  });
});

describe("a bar", () => {
  const scale = scaleOf([], today);
  it("covers its first and last day", () => {
    expect(barOf({ startDate: "2026-12-14", dueDate: "2026-12-20" }, scale)).toEqual({ left: 0, width: 84, mark: false });
  });
  it("is a mark with one date, and nothing with none", () => {
    expect(barOf({ startDate: null, dueDate: "2026-12-21" }, scale)).toEqual({ left: diffDays("2026-12-21", scale.from) * 12, width: 14, mark: true });
    expect(barOf({ startDate: "2026-12-21", dueDate: null }, scale)?.mark).toBe(true);
    expect(barOf({ startDate: null, dueDate: null }, scale)).toBeNull();
  });
});

it("lists tickets under their epic by date, and finished ones only with dates", () => {
  const card = (number: number, over: Partial<TicketCard> = {}) => ({ id: `t${number}`, number, title: "", status: "BACKLOG", type: "IDEA", parent: null, startDate: null, dueDate: null, ...over }) as TicketCard;
  const cards = [
    card(1, { type: "EPIC" }), card(2, { parent: 1 }), card(3, { parent: 1, dueDate: "2026-12-30" }), card(4, { parent: 1, startDate: "2026-12-01" }),
    card(5, { status: "DONE" }), card(6, { status: "DONE", dueDate: "2026-12-02" }), card(7, { type: "EPIC" }), card(8, { type: "EPIC", status: "DONE" }),
  ];
  const lanes = (visible: TicketCard[], narrowed: boolean) => timelineLanes(visible, cards, narrowed).map((l) => [l.id, l.tickets.map((t) => t.number)]);
  expect(lanes(cards, false)).toEqual([["1", [4, 3, 2]], ["7", []], ["0", [6]]]);
  expect(lanes([cards[2]], true)).toEqual([["1", [3]]]);
});
