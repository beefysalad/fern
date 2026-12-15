import { describe, expect, it } from "vitest";
import type { TreeRow } from "./page-tree";
import { restoreRows, setPinned, withoutSubtree } from "./page-tree-optimistic";

const row = (id: string, parentId: string | null, position: number, pinnedToday = false): TreeRow => ({ id, parentId, title: id, position, pinnedToday });
const rows = [row("a", null, 0), row("b", null, 1), row("a1", "a", 0), row("a2", "a", 1), row("a1x", "a1", 0), row("b1", "b", 0)];
const byParent = (list: TreeRow[]) => {
  const m = new Map<string | null, string[]>();
  for (const r of [...list].sort((x, y) => x.position - y.position)) m.set(r.parentId, [...(m.get(r.parentId) ?? []), r.id]);
  return m;
};

describe("setPinned", () => {
  it("flips one row only", () => {
    const next = setPinned(rows, "b", true);
    expect(next.filter((r) => r.pinnedToday).map((r) => r.id)).toEqual(["b"]);
    expect(setPinned(next, "b", false).some((r) => r.pinnedToday)).toBe(false);
  });
  it("leaves unknown ids unchanged", () => {
    expect(setPinned(rows, "zz", true)).toEqual(rows);
  });
});

describe("withoutSubtree", () => {
  it("removes the node, children and grandchildren and returns them", () => {
    const { rows: left, removed } = withoutSubtree(rows, "a");
    expect(left.map((r) => r.id).sort()).toEqual(["b", "b1"]);
    expect(removed.map((r) => r.id).sort()).toEqual(["a", "a1", "a1x", "a2"]);
  });
  it("unknown id changes nothing", () => {
    const out = withoutSubtree(rows, "zz");
    expect(out.rows).toEqual(rows);
    expect(out.removed).toEqual([]);
  });
});

describe("restoreRows", () => {
  it("puts the subtree back with the same per-parent order", () => {
    const { rows: left, removed } = withoutSubtree(rows, "a");
    const back = restoreRows(left, removed);
    expect(back.map((r) => r.id).sort()).toEqual(rows.map((r) => r.id).sort());
    expect(byParent(back)).toEqual(byParent(rows));
  });
  it("does not duplicate rows already present", () => {
    expect(restoreRows(rows, rows.slice(0, 3)).length).toBe(rows.length);
  });
});
