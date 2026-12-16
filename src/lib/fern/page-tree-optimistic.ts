import type { TreeRow } from "./page-tree";

/** The rows with one page's pin set to `pinned`. An unknown id leaves them unchanged. */
export function setPinned(rows: TreeRow[], id: string, pinned: boolean): TreeRow[] {
  return rows.map((r) => (r.id === id ? { ...r, pinnedToday: pinned } : r));
}

/** The rows without `id` and everything beneath it, plus the rows taken out. */
export function withoutSubtree(rows: TreeRow[], id: string): { rows: TreeRow[]; removed: TreeRow[] } {
  if (!rows.some((r) => r.id === id)) return { rows, removed: [] };
  const gone = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of rows) if (r.parentId && gone.has(r.parentId) && !gone.has(r.id)) { gone.add(r.id); grew = true; }
  }
  return { rows: rows.filter((r) => !gone.has(r.id)), removed: rows.filter((r) => gone.has(r.id)) };
}

/** Adds back the rows that are not already there, keeping each parent's children ordered by position. */
export function restoreRows(rows: TreeRow[], removed: TreeRow[]): TreeRow[] {
  const have = new Set(rows.map((r) => r.id));
  const back = removed.filter((r) => !have.has(r.id));
  if (!back.length) return rows;
  return [...rows, ...back].sort((a, b) => a.position - b.position);
}
