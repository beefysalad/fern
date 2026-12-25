// Which ticket can be part of which: an epic holds tickets, a ticket holds sub-tickets, and there it ends.
import type { TicketType } from "./tickets";

/** `number` is null for a ticket that is not made yet. */
export type ParentSelf = { number: number | null; type: TicketType; hasChildren: boolean };
export type ParentTo = { number: number; type: TicketType; /** The type of the parent's own parent. */ parentType: TicketType | null };

/** Why `self` cannot go under `parent`, or null when it can. Loops need no check of their own: they would take a fourth level. */
export function parentRefusal(self: ParentSelf, parent: ParentTo): string | null {
  if (self.type === "EPIC") return "An epic cannot have a parent";
  if (self.number === parent.number) return "A ticket cannot be its own parent";
  if (parent.type === "EPIC") return null;
  if (parent.parentType !== null && parent.parentType !== "EPIC") return "A sub-ticket cannot have sub-tickets of its own";
  return self.hasChildren ? "A ticket with sub-tickets can only go under an epic" : null;
}
