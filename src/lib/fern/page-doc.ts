import { z } from "zod";

/** Limits that keep one page, and one account's pages, a sane size. */
export const PAGE_LIMITS = {
  title: 200,
  blocks: 3000,
  cells: 2000,
  bytes: 300 * 1024,
  nesting: 8,
  plainText: 20_000,
  pagesPerAccount: 1000,
  /** Levels of pages inside pages. A top-level page is level 1. */
  treeDepth: 6,
} as const;

export const COLORS = ["default", "gray", "brown", "red", "orange", "yellow", "green", "blue", "purple", "pink"] as const;
const color = z.enum(COLORS);
const align = z.enum(["left", "center", "right", "justify"]);

const styles = z.object({
  bold: z.literal(true), italic: z.literal(true), underline: z.literal(true), strike: z.literal(true), code: z.literal(true),
  textColor: color, backgroundColor: color,
}).partial().strict();
const plainStyles = z.object({}).strict();

const text = z.object({ type: z.literal("text"), text: z.string().max(PAGE_LIMITS.bytes), styles }).strict();
/** Only links that cannot run script. */
const href = z.string().max(2048).refine((value) => {
  try { return ["http:", "https:", "mailto:"].includes(new URL(value).protocol); } catch { return false; }
}, "Links must be http, https or mailto");
const link = z.object({ type: z.literal("link"), href, content: z.array(text) }).strict();
const inline = z.array(z.union([text, link]));
const plain = z.array(z.object({ type: z.literal("text"), text: z.string().max(PAGE_LIMITS.bytes), styles: plainStyles }).strict());

const textProps = { backgroundColor: color, textColor: color, textAlignment: align };
const props = (extra: z.ZodRawShape = {}) => z.object({ ...textProps, ...extra }).partial().strict();

const cell = z.object({
  type: z.literal("tableCell"),
  props: z.object({ ...textProps, colspan: z.number().int().min(1).max(50), rowspan: z.number().int().min(1).max(50) }).partial().strict(),
  content: inline,
}).strict();
const tableContent = z.object({
  type: z.literal("tableContent"),
  columnWidths: z.array(z.number().min(0).max(5000).nullable()).max(50),
  headerRows: z.number().int().min(0).max(100).optional(),
  headerCols: z.number().int().min(0).max(50).optional(),
  rows: z.array(z.object({ cells: z.array(z.union([cell, inline])).min(1).max(50) }).strict()).min(1).max(200),
}).strict();

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const block = <T extends string, P extends z.ZodType, C extends z.ZodType | null>(type: T, p: P, content: C) =>
  z.object({ id, type: z.literal(type), props: p.optional(), ...(content ? { content: (content as z.ZodType).optional() } : {}) }).strict();

const blockSchema = z.discriminatedUnion("type", [
  block("paragraph", props(), inline),
  block("heading", props({ level: z.number().int().min(1).max(3), isToggleable: z.boolean() }), inline),
  block("bulletListItem", props(), inline),
  block("numberedListItem", props({ start: z.number().int().min(1).max(1_000_000) }), inline),
  block("checkListItem", props({ checked: z.boolean() }), inline),
  block("toggleListItem", props(), inline),
  block("quote", z.object({ backgroundColor: color, textColor: color }).partial().strict(), inline),
  block("codeBlock", z.object({ language: z.string().max(40) }).partial().strict(), plain),
  block("divider", z.object({}).strict(), null),
  block("table", z.object({ textColor: color }).partial().strict(), tableContent),
]);

export type PageBlock = { id: string; type: string; props?: Record<string, unknown>; content?: unknown; children?: PageBlock[] };

export class PageDocError extends Error {}

type Walk = { blocks: number; cells: number; ids: Set<string> };

function walk(nodes: unknown, depth: number, state: Walk): PageBlock[] {
  if (!Array.isArray(nodes)) throw new PageDocError("Blocks must be a list");
  // An empty list of children under the deepest allowed block is not another level.
  if (nodes.length && depth > PAGE_LIMITS.nesting) throw new PageDocError("Blocks are nested too deeply");
  return nodes.map((node): PageBlock => {
    if (typeof node !== "object" || node === null || Array.isArray(node)) throw new PageDocError("A block must be an object");
    const { children, ...rest } = node as Record<string, unknown>;
    const parsed = blockSchema.safeParse(rest);
    if (!parsed.success) throw new PageDocError(`Invalid block: ${parsed.error.issues[0]?.path.join(".") || "shape"} ${parsed.error.issues[0]?.message ?? ""}`.trim());
    const value = parsed.data as PageBlock;
    if (++state.blocks > PAGE_LIMITS.blocks) throw new PageDocError("Too many blocks");
    if (state.ids.has(value.id)) throw new PageDocError("Duplicate block id");
    state.ids.add(value.id);
    if (value.type === "table") countTable(value.content as z.infer<typeof tableContent>, state);
    return { ...value, children: walk(children ?? [], depth + 1, state) };
  });
}

function countTable(content: z.infer<typeof tableContent> | undefined, state: Walk) {
  // The editor cannot open a table without rows, so a missing body is refused rather than stored.
  if (!content) throw new PageDocError("A table needs rows");
  for (const row of content.rows) state.cells += row.cells.length;
  if (state.cells > PAGE_LIMITS.cells) throw new PageDocError("Too many table cells");
  checkGrid(content);
}

/**
 * Lays the cells out the way the editor does: each cell takes the next free column, and a row or column span also
 * takes the squares below or beside it. Every row must come out the same width and no span may run past the last
 * row, or the editor cannot open the table.
 */
/** The most columns a table may span, counting merged ones; the same as the column widths the editor keeps. */
const MAX_TABLE_COLUMNS = 50;

function checkGrid(content: z.infer<typeof tableContent>) {
  const taken: Set<number>[] = content.rows.map(() => new Set());
  let width = -1;
  content.rows.forEach((row, r) => {
    let col = 0;
    for (const c of row.cells) {
      const props = Array.isArray(c) ? {} : c.props;
      const colspan = props.colspan ?? 1, rowspan = props.rowspan ?? 1;
      while (taken[r].has(col)) col++;
      if (r + rowspan > content.rows.length) throw new PageDocError("A table cell runs past the last row");
      for (let dr = 0; dr < rowspan; dr++) for (let dc = 0; dc < colspan; dc++) {
        if (taken[r + dr].has(col + dc)) throw new PageDocError("Table cells overlap");
        taken[r + dr].add(col + dc);
      }
      col += colspan;
    }
  });
  for (const t of taken) {
    const w = t.size ? Math.max(...t) + 1 : 0;
    if (w > MAX_TABLE_COLUMNS) throw new PageDocError("A table has too many columns");
    if (width === -1) width = w;
    if (w !== width || t.size !== w) throw new PageDocError("Table rows must have the same number of cells");
  }
}

/** Checks a document from the editor and returns it. Throws PageDocError with a short reason if anything is off. */
export function parsePageDoc(input: unknown): PageBlock[] {
  let size = 0;
  try { size = new TextEncoder().encode(JSON.stringify(input) ?? "").length; } catch { throw new PageDocError("This page is too large or too deeply nested"); }
  if (size > PAGE_LIMITS.bytes) throw new PageDocError("This page is too large");
  return withoutNul(walk(input, 1, { blocks: 0, cells: 0, ids: new Set() }));
}

/**
 * PostgreSQL text and JSONB cannot hold U+0000. Pasted text sometimes carries one; dropping it keeps the page
 * savable (the character is invisible anyway) instead of failing every save and retrying forever.
 */
function withoutNul<T>(value: T): T {
  if (typeof value === "string") return (value.includes("\u0000") ? value.replaceAll("\u0000", "") : value) as T;
  if (Array.isArray(value)) return value.map(withoutNul) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutNul(v)])) as T;
  return value;
}

export const pageTitleSchema = z.string().max(PAGE_LIMITS.title).transform((value) => value.replaceAll("\u0000", "").replace(/\s+/g, " ").trim());

type Inline = { text?: string; content?: Inline[] };
function inlineText(items: unknown): string {
  return Array.isArray(items) ? (items as Inline[]).map((item) => item.text ?? inlineText(item.content)).join("") : "";
}
function blockText(block: PageBlock): string[] {
  const parts: string[] = [];
  const content = block.content as { type?: string; rows?: { cells: unknown[] }[] } | unknown[] | undefined;
  if (Array.isArray(content)) parts.push(inlineText(content));
  else if (content?.type === "tableContent") {
    for (const row of content.rows ?? []) for (const c of row.cells) parts.push(inlineText(Array.isArray(c) ? c : (c as { content?: unknown }).content));
  }
  for (const child of block.children ?? []) parts.push(...blockText(child));
  return parts;
}

/** The words of a document, one space between blocks, cut to the stored limit. */
export function docToPlainText(doc: PageBlock[]): string {
  return doc.flatMap(blockText).join(" ").replace(/\s+/g, " ").trim().slice(0, PAGE_LIMITS.plainText);
}

/** A short single line for lists and the Today card. */
export function previewOf(plainText: string, length = 140): string {
  return plainText.length <= length ? plainText : plainText.slice(0, length).replace(/\s+\S*$/, "") + "…";
}

type Node = { type?: string; text?: string; styles?: Record<string, unknown>; href?: string; content?: unknown };
const isCode = (n: Node) => n.type === "text" && !!n.styles?.code;

/** A link whose label has code in it becomes link, code, link: the editor allows no link mark on code either. */
function splitLink(link: Node): Node[] {
  const items = link.content as Node[];
  if (!items.some(isCode)) return [link];
  const out: Node[] = [];
  let run: Node[] = [];
  const flush = () => { if (run.length) out.push({ ...link, content: run }); run = []; };
  for (const n of items) { if (isCode(n)) { flush(); out.push(n); } else run.push(n); }
  flush();
  return out;
}

/**
 * The editor allows no other mark on code text, not bold, italic, colour or a link, and refuses to open a page that
 * has one (older imports could write them). Keeps the code mark alone and unwraps code from links; returns the same
 * blocks when there is nothing to change.
 */
export function dropMarksOnCode<T>(value: T): T {
  if (Array.isArray(value)) {
    const mapped = value.map(dropMarksOnCode);
    const flat = mapped.flatMap((v) => (v && typeof v === "object" && (v as Node).type === "link" && Array.isArray((v as Node).content) ? splitLink(v as Node) : [v]));
    const same = flat.length === value.length && flat.every((v, i) => v === value[i]);
    return same ? value : (flat as T);
  }
  if (value && typeof value === "object") {
    const o = value as Node;
    if (o.type === "text" && o.styles && o.styles.code && Object.keys(o.styles).length > 1) return { ...o, styles: { code: true } } as T;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) { const n = dropMarksOnCode(v); if (n !== v) changed = true; out[k] = n; }
    return changed ? (out as T) : value;
  }
  return value;
}

const isColorKey = (k: string) => k === "textColor" || k === "backgroundColor";
const known = (v: unknown) => typeof v === "string" && (COLORS as readonly string[]).includes(v);

/**
 * Text pasted from another page can carry a colour like rgb(255, 0, 0), which Fern's colour list does not hold and the
 * server refuses, leaving the whole page unsavable. Turns those into the default colour (a style is dropped);
 * returns the same blocks when there is nothing to change.
 */
export function dropUnknownColors<T>(value: T): T {
  if (Array.isArray(value)) {
    const next = value.map(dropUnknownColors);
    return next.some((v, i) => v !== value[i]) ? (next as T) : value;
  }
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      let n: unknown;
      if (k === "props" && v && typeof v === "object") {
        const props = v as Record<string, unknown>;
        const bad = Object.keys(props).filter((p) => isColorKey(p) && !known(props[p]));
        n = bad.length ? { ...props, ...Object.fromEntries(bad.map((p) => [p, "default"])) } : v;
      } else if (k === "styles" && v && typeof v === "object") {
        const styles = v as Record<string, unknown>;
        const bad = Object.keys(styles).filter((p) => isColorKey(p) && !known(styles[p]));
        n = bad.length ? Object.fromEntries(Object.entries(styles).filter(([p]) => !bad.includes(p))) : v;
      } else n = dropUnknownColors(v);
      if (n !== v) changed = true;
      out[k] = n;
    }
    return changed ? (out as T) : value;
  }
  return value;
}

/**
 * Pasted HTML can still bring in a heading of level 4 to 6, which the editor builds before any menu limits apply and
 * the server refuses. Makes them level 3; returns the same blocks when there is nothing to change.
 */
export function clampHeadings<T>(value: T): T {
  if (Array.isArray(value)) {
    const next = value.map(clampHeadings);
    return next.some((v, i) => v !== value[i]) ? (next as T) : value;
  }
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      let n: unknown;
      if (k === "props" && o.type === "heading" && v && typeof v === "object" && typeof (v as { level?: unknown }).level === "number" && (v as { level: number }).level > 3) n = { ...(v as object), level: 3 };
      else n = clampHeadings(v);
      if (n !== v) changed = true;
      out[k] = n;
    }
    return changed ? (out as T) : value;
  }
  return value;
}
