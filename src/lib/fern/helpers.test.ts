import { expect, it } from "vitest";
import { desksFor, helpersOf, isAtWork } from "./helpers";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 12, minute));
const app = (id: string, name: string | null, since: number, used?: number) => ({ id, name, since: at(since), lastUsedAt: used === undefined ? null : at(used) });

it("shows one Claude and one Codex, named after the connection used last", () => {
  const helpers = helpersOf([app("a", "Claude Code (fern)", 1, 5), app("b", "Claude", 2, 9), app("c", " codex ", 3), app("d", "Claude Code (work)", 4)]);
  expect(helpers).toEqual([
    { id: "a", name: "Claude", kind: "claude", lastUsedAt: at(9).toISOString() },
    { id: "c", name: "codex", kind: "codex", lastUsedAt: null },
  ]);
});
it("shows any other name as a neutral helper", () => {
  const helpers = helpersOf([app("a", "Claude Pro", 1), app("b", "<b>Codex</b>", 2), app("c", null, 3), app("d", " ", 4), app("e", "Claude Pro", 5)]);
  expect(helpers.map((h) => [h.name, h.kind])).toEqual([["Claude Pro", "other"], ["<b>Codex</b>", "other"], ["An app", "other"], ["An app", "other"]]);
});
it("keeps the left desk for Claude and the right one for Codex, and gives a free one to someone else", () => {
  const all = helpersOf([app("x", "Cursor", 1), app("y", "Zed", 2), app("a", "Claude", 3), app("c", "Codex", 4)]);
  const who = (names: string[]) => { const d = desksFor(all.filter((h) => names.includes(h.name))); return [d.left?.name, d.right?.name, d.rest.map((h) => h.name)]; };
  expect(who(["Cursor", "Zed", "Claude", "Codex"])).toEqual(["Claude", "Codex", ["Cursor", "Zed"]]);
  expect(who(["Cursor", "Claude"])).toEqual(["Claude", "Cursor", []]);
  expect(who(["Codex"])).toEqual([undefined, "Codex", []]);
  expect(who(["Cursor", "Zed"])).toEqual(["Cursor", "Zed", []]);
});
it("is at work for 5 minutes after it used Fern", () => {
  const used = { lastUsedAt: at(0).toISOString() };
  expect([isAtWork(used, at(5).getTime() - 1), isAtWork(used, at(5).getTime()), isAtWork({ lastUsedAt: null }, at(0).getTime())]).toEqual([true, false, false]);
});
