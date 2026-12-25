import { markdownToBlocks } from "@/lib/fern/markdown-blocks";
import { docToPlainText, type PageBlock } from "@/lib/fern/page-doc";
import { blocksToMarkdown } from "./blocks-to-markdown";

type Props = Record<string, unknown>;
type Item = { type?: string; text?: string };

/** What the editor writes out on every block even when nobody chose it. */
const DEFAULTS: Props = { textColor: "default", backgroundColor: "default", textAlignment: "left", isToggleable: false, colspan: 1, rowspan: 1 };
const chosen = (props: Props = {}): Props => Object.fromEntries(Object.entries(props).filter(([key, value]) => DEFAULTS[key] !== value));

/** Text without the spaces at its two ends: Markdown drops them, and nobody can see them. */
function trimmed(items: Item[]): Item[] {
  const out = [...items];
  while (out[0]?.type === "text") {
    const text = out[0].text!.trimStart();
    if (text) { out[0] = { ...out[0], text }; break; }
    out.shift();
  }
  while (out.at(-1)?.type === "text") {
    const text = out.at(-1)!.text!.trimEnd();
    if (text) { out[out.length - 1] = { ...out.at(-1), text }; break; }
    out.pop();
  }
  return out;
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
  const before = plain(blocks);
  return text(before) === text(plain(markdownToBlocks(blocksToMarkdown(before))));
}

/** The Markdown reader numbers blocks from m0, which would clash with the page's own ids. */
export const withFreshIds = (blocks: PageBlock[]): PageBlock[] =>
  blocks.map((b) => ({ ...b, id: `a${crypto.randomUUID()}`, ...(b.children ? { children: withFreshIds(b.children) } : {}) }));

const levelOf = (block: PageBlock): number => (block.type === "heading" ? Number(block.props?.level) || 1 : Infinity);

/**
 * The page with new Markdown under one heading. The section runs to the next heading of the same or a higher level;
 * the heading and every block outside the section are kept as they are. Throws when the section cannot be found for
 * certain, or holds something the Markdown reading of it does not show, since replacing it would lose that unseen.
 */
export function replaceSection(doc: PageBlock[], heading: string, markdown: string): PageBlock[] {
  const wanted = heading.replace(/\s+/g, " ").trim();
  const found = doc.flatMap((b, i) => (b.type === "heading" && docToPlainText([{ ...b, children: [] }]) === wanted ? [i] : []));
  if (!found.length) throw new Error("There is no heading with that text on the page; use its words without # signs or styling");
  if (found.length > 1) throw new Error("More than one heading has that text, so it is not clear which section to replace");
  const [at] = found;
  const level = levelOf(doc[at]);

  const blocks = markdownToBlocks(markdown);
  if (!blocks.length) throw new Error("Give the new text of the section");
  if (blocks.some((b) => levelOf(b) <= level)) throw new Error("Leave out the heading itself, and use only smaller headings inside the section");

  const next = doc.findIndex((b, i) => i > at && levelOf(b) <= level);
  const end = next === -1 ? doc.length : next;
  if (doc[at].children?.length || !survivesMarkdown(doc.slice(at + 1, end))) {
    throw new Error("The section has formatting or content that Markdown cannot keep, so nothing was changed; edit it in Fern, or add to the page instead");
  }
  return [...doc.slice(0, at + 1), ...withFreshIds(blocks), ...doc.slice(end)];
}
