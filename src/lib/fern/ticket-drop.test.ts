import { describe, expect, it } from "vitest";
import { dropPlace, stepPlace } from "./ticket-drop";
import { placeCard, type TicketCard } from "./tickets";

const column = [{ id: "a", middle: 10 }, { id: "b", middle: 30 }, { id: "c", middle: 50 }];

/** The column's ids after the drop, by the same rule the board and the server use. */
function dropped(y: number, movingId: string): string[] {
  const cards = column.map(({ id }) => ({ id, status: "NEXT" }) as TicketCard);
  return placeCard(cards, movingId, "NEXT", dropPlace(column, y, movingId)).map((card) => card.id);
}

describe("dropPlace", () => {
  it("lands above the first card", () => {
    expect(dropPlace(column, 0, "x")).toEqual({ before: "a" });
  });
  it("lands between two cards", () => {
    expect(dropPlace(column, 20, "x")).toEqual({ before: "b" });
    expect(dropPlace(column, 40, "x")).toEqual({ before: "c" });
  });
  it("lands below the last card", () => {
    expect(dropPlace(column, 99, "x")).toEqual({ after: "c" });
  });
  it("keeps a card where it is when dropped on itself, never naming itself", () => {
    for (const [id, middle] of [["a", 10], ["b", 30], ["c", 50]] as const) {
      for (const y of [middle - 5, middle, middle + 5]) {
        expect(dropped(y, id)).toEqual(["a", "b", "c"]);
        expect(JSON.stringify(dropPlace(column, y, id))).not.toContain(`"${id}"`);
      }
    }
  });
  it("moves a card within its own column", () => {
    expect(dropped(99, "a")).toEqual(["b", "c", "a"]);
    expect(dropped(0, "c")).toEqual(["c", "a", "b"]);
  });
  it("is the top of an empty column, or of one holding only the moving card", () => {
    expect(dropPlace([], 40, "x")).toBe("top");
    expect(dropPlace([{ id: "a", middle: 10 }], 40, "a")).toBe("top");
  });
});

describe("stepPlace", () => {
  const ids = ["a", "b", "c"];
  it("swaps with the neighbour", () => {
    expect(stepPlace(ids, "b", "up")).toEqual({ before: "a" });
    expect(stepPlace(ids, "b", "down")).toEqual({ after: "c" });
  });
  it("is null at both edges", () => {
    expect(stepPlace(ids, "a", "up")).toBeNull();
    expect(stepPlace(ids, "c", "down")).toBeNull();
  });
  it("is null for a card that is not there", () => {
    expect(stepPlace(ids, "x", "up")).toBeNull();
    expect(stepPlace(ids, "x", "down")).toBeNull();
  });
});
