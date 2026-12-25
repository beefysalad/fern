// Which ticket can be part of which: an epic holds tickets, a ticket holds sub-tickets, and there it ends.
import { refOf, type TicketCard, type TicketType } from "./tickets";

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

type Card = Pick<TicketCard, "number" | "title" | "type" | "status" | "parent">;

/** The open epics and tickets that `self` can go under, epics first, and the one it is under now. */
export function parentOptions(tickets: Card[], self: { key: string; number?: number }, type: TicketType, chosen: number | null): { value: number; label: string; done: boolean }[] {
  const types = new Map(tickets.map((t) => [t.number, t.type]));
  const me: ParentSelf = { number: self.number ?? null, type, hasChildren: self.number !== undefined && tickets.some((t) => t.parent === self.number) };
  const can = tickets.filter((t) => t.number === chosen
    || (t.status !== "DONE" && parentRefusal(me, { number: t.number, type: t.type, parentType: t.parent === null ? null : types.get(t.parent) ?? null }) === null));
  const options = [...can.filter((t) => t.type === "EPIC"), ...can.filter((t) => t.type !== "EPIC")]
    .map((t) => ({ value: t.number, label: `${refOf({ key: self.key, number: t.number })} ${t.title}`, done: t.status === "DONE" }));
  if (chosen !== null && !types.has(chosen)) options.unshift({ value: chosen, label: refOf({ key: self.key, number: chosen }), done: false });
  return options;
}
