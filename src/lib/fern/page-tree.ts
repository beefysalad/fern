export type TreeRow = { id: string; parentId: string | null; title: string; position: number; pinnedToday: boolean };
export type TreeNode<T extends TreeRow = TreeRow> = T & { children: TreeNode<T>[] };

/** Nests a flat list, keeping each parent's children in the order given. Rows whose parent is missing go to the top level. */
export function buildTree<T extends TreeRow>(rows: T[]): TreeNode<T>[] {
  const nodes = new Map<string, TreeNode<T>>(rows.map((row) => [row.id, { ...row, children: [] }]));
  const roots: TreeNode<T>[] = [];
  for (const row of rows) {
    const node = nodes.get(row.id)!;
    const parent = row.parentId ? nodes.get(row.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

/** The pages above `id`, outermost first, not including `id`. */
export function ancestorsOf(rows: TreeRow[], id: string): TreeRow[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const chain: TreeRow[] = [];
  for (let at = byId.get(id)?.parentId; at && chain.length < 20; at = byId.get(at)?.parentId) {
    const row = byId.get(at);
    if (!row) break;
    chain.unshift(row);
  }
  return chain;
}

export type FlatRow<T extends TreeRow = TreeRow> = { node: TreeNode<T>; depth: number };

/** The rows to draw, top to bottom, hiding the children of collapsed pages. */
export function visibleRows<T extends TreeRow>(tree: TreeNode<T>[], expanded: ReadonlySet<string>): FlatRow<T>[] {
  const out: FlatRow<T>[] = [];
  const walk = (nodes: TreeNode<T>[], depth: number) => {
    for (const node of nodes) {
      out.push({ node, depth });
      if (expanded.has(node.id)) walk(node.children, depth + 1);
    }
  };
  walk(tree, 0);
  return out;
}

export const pageTitle = (title: string) => title || "Untitled";
