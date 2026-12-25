import { expect, it } from "vitest";
import { parentRefusal } from "./ticket-parent";

const self = { number: 1, type: "FEATURE" as const, hasChildren: false };
const epic = { number: 9, type: "EPIC" as const, parentType: null };
const ticket = { number: 2, type: "BUG" as const, parentType: null };

it("allows an epic, a ticket without a parent, and a ticket in an epic as parents", () => {
  expect(parentRefusal(self, epic)).toBeNull();
  expect(parentRefusal(self, ticket)).toBeNull();
  expect(parentRefusal(self, { ...ticket, parentType: "EPIC" })).toBeNull();
  expect(parentRefusal({ ...self, hasChildren: true }, epic)).toBeNull();
  expect(parentRefusal({ ...self, number: null }, ticket)).toBeNull();
});

it("refuses an epic with a parent, a loop, and a fourth level", () => {
  expect(parentRefusal({ ...self, type: "EPIC" }, epic)).toBe("An epic cannot have a parent");
  expect(parentRefusal(self, { ...ticket, number: 1 })).toBe("A ticket cannot be its own parent");
  expect(parentRefusal(self, { ...ticket, parentType: "CHORE" })).toBe("A sub-ticket cannot have sub-tickets of its own");
  expect(parentRefusal({ ...self, hasChildren: true }, ticket)).toBe("A ticket with sub-tickets can only go under an epic");
});
