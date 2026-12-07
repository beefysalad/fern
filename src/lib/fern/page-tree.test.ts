import { describe, expect, it } from "vitest";
import { ancestorsOf, buildTree, visibleRows, type TreeRow } from "./page-tree";

const row = (id: string, parentId: string | null, position = 0): TreeRow => ({ id, parentId, title: id, position, pinnedToday: false });
const rows = [row("a", null), row("b", "a"), row("c", "b"), row("d", null, 1), row("e", "a", 1)];

describe("page tree", () => {
  it("nests rows and keeps the given order", () => {
    const tree = buildTree(rows);
    expect(tree.map((n) => n.id)).toEqual(["a", "d"]);
    expect(tree[0].children.map((n) => n.id)).toEqual(["b", "e"]);
    expect(tree[0].children[0].children.map((n) => n.id)).toEqual(["c"]);
  });
  it("puts rows with a missing parent at the top", () => {
    expect(buildTree([row("x", "gone")]).map((n) => n.id)).toEqual(["x"]);
  });
  it("lists ancestors outermost first", () => {
    expect(ancestorsOf(rows, "c").map((r) => r.id)).toEqual(["a", "b"]);
    expect(ancestorsOf(rows, "a")).toEqual([]);
    expect(ancestorsOf(rows, "nope")).toEqual([]);
  });
  it("hides the children of collapsed pages", () => {
    const tree = buildTree(rows);
    expect(visibleRows(tree, new Set()).map((r) => r.node.id)).toEqual(["a", "d"]);
    expect(visibleRows(tree, new Set(["a", "b"])).map((r) => `${r.depth}${r.node.id}`)).toEqual(["0a", "1b", "2c", "1e", "0d"]);
  });
});
