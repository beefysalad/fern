// Where a card goes when it is dropped, or moved one step with the keyboard or a button.
import type { Place } from "./tickets";

/** Where a drop lands, from the visible cards' vertical middles. Empty column: "top". */
export function dropPlace(cards: { id: string; middle: number }[], y: number, movingId: string): Place {
  // Without the moving card, a drop on itself falls between its two neighbours, which is where it already is.
  const others = cards.filter((card) => card.id !== movingId);
  const next = others.find((card) => card.middle > y);
  if (next) return { before: next.id };
  const last = others.at(-1);
  return last ? { after: last.id } : "top";
}

/** The next place for a keyboard or button move, or null at the edge. */
export function stepPlace(ids: string[], id: string, dir: "up" | "down"): Place | null {
  const at = ids.indexOf(id);
  const neighbour = at < 0 ? undefined : ids[dir === "up" ? at - 1 : at + 1];
  if (neighbour === undefined) return null;
  return dir === "up" ? { before: neighbour } : { after: neighbour };
}
