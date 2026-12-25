import { expect, it } from "vitest";
import { isOver, isTooLong, type Doing } from "./doing";

const film: Doing = { use: "tv", item: "v1", since: 1000, flow: null };
const open = [{ id: "v1", doneAt: null }];

it("goes on while the item waits in Vault, and while Vault has not been read yet", () => {
  expect(isOver(film, null, open)).toBe(false);
  expect(isOver(film, null, undefined)).toBe(false);
  expect(isOver({ ...film, use: "deck", item: null }, null, [])).toBe(false);
});
it("ends when the item is finished or deleted in Vault", () => {
  expect(isOver(film, null, [{ id: "v1", doneAt: "2026-12-25T10:00:00Z" }])).toBe(true);
  expect(isOver(film, null, [])).toBe(true);
});
it("ends when a Flow session starts, but not because of one that was already running", () => {
  expect(isOver(film, "f1", open)).toBe(true);
  expect(isOver({ ...film, flow: "f1" }, "f1", open)).toBe(false);
  expect(isOver({ ...film, flow: "f1" }, null, open)).toBe(false);
  expect(isOver({ ...film, flow: "f1" }, "f2", open)).toBe(true);
});
it("ends after 4 hours", () => {
  expect(isTooLong(film, 1000 + 4 * 3_600_000 - 1)).toBe(false);
  expect(isTooLong(film, 1000 + 4 * 3_600_000)).toBe(true);
});
