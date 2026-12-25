import { markdownToBlocks } from "@/lib/fern/markdown-blocks";
import { docToPlainText, type PageBlock } from "@/lib/fern/page-doc";
import { blocksToMarkdown, splitEdges } from "./blocks-to-markdown";

type Props = Record<string, unknown>;
type Item = { type?: string; text?: string; styles?: Props };

/** What the editor writes out on every block even when nobody chose it. */
const DEFAULTS: Props = { textColor: "default", backgroundColor: "default", textAlignment: "left", isToggleable: false, colspan: 1, rowspan: 1 };
const chosen = (props: Props = {}): Props => Object.fromEntries(Object.entries(props).filter(([key, value]) => DEFAULTS[key] !== value));

const isPlain = (item?: Item) => item?.type === "text" && !Object.keys(item.styles ?? {}).length;

/** Bold and italic do not show on a space, so the spaces at the ends of such a run count as plain text. */
function runs(items: Item[]): Item[] {
  const out: Item[] = [];
  const add = (item: Item) => {
    const last = out.at(-1);
    if (item.type === "text" && !item.text) return;
    if (item.type === "text" && last?.type === "text" && text(last.styles) === text(item.styles)) out[out.length - 1] = { ...last, text: last.text! + item.text };
    else out.push(item);
  };
  for (const item of items) {
    const styles = Object.keys(item.styles ?? {});
    if (item.type !== "text" || !styles.length || styles.some((s) => s !== "bold" && s !== "italic")) { add(item); continue; }
    const [before, middle, after] = splitEdges(item.text!);
    add({ type: "text", text: before, styles: {} });
    add({ ...item, text: middle });
    add({ type: "text", text: after, styles: {} });
  }
  return out;
}

/**
 * Text without the plain spaces at its two ends: Markdown drops them, and nobody can see them. A line break or a
 * space with a color or a line under it does show, so it stays and counts.
 */
function trimmed(items: Item[]): Item[] {
  const out = runs(items);
  const lineBreak = (value: string) => Math.max(value.lastIndexOf("\n"), value.lastIndexOf("\r")) + 1;
  if (isPlain(out[0])) {
    const [before, middle, after] = splitEdges(out[0].text!);
    out[0] = { ...out[0], text: before.slice(before.search(/[\r\n]|$/)) + middle + after };
  }
  const last = out.length - 1;
  if (isPlain(out[last])) {
    const [before, middle, after] = splitEdges(out[last].text!);
    // Nothing but white space comes back as `before`, and here it is all at the end of the line.
    out[last] = { ...out[last], text: middle ? before + middle + after.slice(0, lineBreak(after)) : before.slice(0, lineBreak(before)) };
  }
  return out.filter((item) => item.type !== "text" || item.text);
}

function plainContent({ type, content }: PageBlock): unknown {
  if (type === "table") {
    const table = content as { rows: { cells: unknown[] }[] };
    const cell = (c: unknown) => {
      const { props, content: items } = Array.isArray(c) ? { props: {}, content: c } : (c as { props?: Props; content: Item[] });
      return { type: "tableCell", props: chosen(props), content: trimmed(items) };
    };
    return { ...table, rows: table.rows.map((row) => ({ cells: row.cells.map(cell) })) };
  }
  if (type === "divider") return undefined;
  const items = (content ?? []) as Item[];
  return type === "codeBlock" ? items : trimmed(items);
}

const isBlank = (b: PageBlock) => b.type === "paragraph" && !(b.content as unknown[]).length && !b.children!.length && !Object.keys(b.props!).length;

/** The blocks with everything left out that makes no visible difference: ids, default settings and blank lines. */
const plain = (blocks: PageBlock[]): PageBlock[] =>
  blocks
    .map((b) => ({ id: "", type: b.type, props: chosen(b.props), content: plainContent(b), children: plain(b.children ?? []) }))
    .filter((b) => !isBlank(b));

/** JSON with sorted keys, so the order they were saved in does not count. */
const text = (value: unknown): string =>
  JSON.stringify(value, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** Whether an assistant that read these blocks as Markdown has seen all there is to them. */
function survivesMarkdown(blocks: PageBlock[]): boolean {
  return text(plain(blocks)) === text(plain(markdownToBlocks(blocksToMarkdown(blocks))));
}

/** The Markdown reader numbers blocks from m0, which would clash with the page's own ids. */
export const withFreshIds = (blocks: PageBlock[]): PageBlock[] =>
  blocks.map((b) => ({ ...b, id: `a${crypto.randomUUID()}`, ...(b.children ? { children: withFreshIds(b.children) } : {}) }));

/** Characters that take no space on the page, such as a zero-width space. */
const INVISIBLE = /[\s\p{Cc}\p{Default_Ignorable_Code_Point}]/gu;

const levelOf = (block: PageBlock): number => (block.type === "heading" ? Number(block.props?.level) || 1 : Infinity);

/**
 * The page with new Markdown under one heading. The section runs to the next heading of the same or a higher level;
 * the heading and every block outside the section are kept as they are. Throws when the section cannot be found for
 * certain, or holds something the Markdown reading of it does not show, since replacing it would lose that unseen.
 */
export function replaceSection(doc: PageBlock[], heading: string, markdown: string): PageBlock[] {
  const wanted = heading.replace(/\s+/g, " ").trim();
  const words = (b: PageBlock) => docToPlainText([{ ...b, children: [] }]);
  const count = (blocks: PageBlock[], name: string): number =>
    blocks.reduce((sum, b) => sum + (b.type === "heading" && words(b) === name ? 1 : 0) + count(b.children ?? [], name), 0);
  const at = doc.findIndex((b) => b.type === "heading" && words(b) === wanted);
  if (at === -1) throw new Error("There is no heading with that text at the top level of the page; use its words without # signs or styling");
  // Markdown also shows a heading inside another block, or typed as "# Plan" in plain text, as a heading. The
  // assistant cannot tell those from the real one, so look for the heading the way it reads there as well.
  const read = (blocks: PageBlock[]) => markdownToBlocks(blocksToMarkdown(blocks));
  const [shown] = read([{ ...doc[at], children: [] }]);
  if (count(doc, wanted) > 1 || count(read(doc), shown ? words(shown) : wanted) > 1) {
    throw new Error("More than one heading has that text, so it is not clear which section to replace");
  }
  const level = levelOf(doc[at]);

  const blocks = markdownToBlocks(markdown.replaceAll("\0", "")); // saving drops these too
  if (!docToPlainText(blocks).replace(INVISIBLE, "")) throw new Error("Give the new text of the section");
  if (blocks.some((b) => levelOf(b) <= level)) throw new Error("Leave out the heading itself, and use only smaller headings inside the section");

  const next = doc.findIndex((b, i) => i > at && levelOf(b) <= level);
  const end = next === -1 ? doc.length : next;
  if (doc[at].children?.length || !survivesMarkdown(doc.slice(at + 1, end))) {
    throw new Error("The section has formatting or content that Markdown cannot keep, so nothing was changed; edit it in Fern, or add to the page instead");
  }
  return [...doc.slice(0, at + 1), ...withFreshIds(blocks), ...doc.slice(end)];
}
