import { PAGE_LIMITS, dropMarksOnCode, type PageBlock } from "./page-doc";

/**
 * A small line-based Markdown reader for agent-written pages. It understands headings, paragraphs (one per
 * non-blank line), bullet / numbered / check lists with indentation, fenced code, GFM pipe tables, and inline
 * bold, italic, code and links. Everything else is kept as plain text. Raw HTML is never interpreted: it is just text.
 */

type Styles = Record<string, true>;
type TextItem = { type: "text"; text: string; styles: Styles };
type LinkItem = { type: "link"; href: string; content: TextItem[] };
type Item = TextItem | LinkItem;

const tooLarge = () => new Error("Page is too large");
const MAX_HREF = 2048;

function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (!href || href.length > MAX_HREF) return null;
  try {
    return ["http:", "https:", "mailto:"].includes(new URL(href).protocol) ? href : null;
  } catch {
    return null;
  }
}

function push(out: Item[], text: string, styles: Styles) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === "text" && JSON.stringify(last.styles) === JSON.stringify(styles)) last.text += text;
  else out.push({ type: "text", text, styles: { ...styles } });
}

function append(out: Item[], items: Item[]) {
  for (const item of items) {
    if (item.type === "text") push(out, item.text, item.styles);
    else out.push(item);
  }
}

/** Next index of `needle` at or after `from`. Remembers the last answer so a scan of unmatched markers stays linear. */
function finder(source: string, needle: string) {
  let known: { from: number; pos: number } | null = null;
  return (from: number): number => {
    if (known && from >= known.from && (known.pos === -1 || from <= known.pos)) return known.pos;
    known = { from, pos: source.indexOf(needle, from) };
    return known.pos;
  };
}

/** Styles nest this deep at most; anything inside is kept as literal text. */
const MAX_INLINE_DEPTH = 6;

function inline(source: string, styles: Styles = {}, allowLinks = true, depth = 0): Item[] {
  const out: Item[] = [];
  if (depth > MAX_INLINE_DEPTH) { push(out, source, styles); return out; }
  const nextTick = finder(source, "`");
  const nextClose = finder(source, "]");
  const nextOpenParen = finder(source, "(");
  const nextCloseParen = finder(source, ")");
  const nextBold = finder(source, "**");
  const nextStar = finder(source, "*");
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "`") {
      const end = nextTick(i + 1);
      // The editor allows no other mark on code, so it drops the surrounding bold or italic.
      if (end > i + 1) { push(out, source.slice(i + 1, end), { code: true }); i = end + 1; continue; }
    } else if (ch === "[") {
      const close = nextClose(i + 1);
      if (close >= 0 && source[close + 1] === "(") {
        let end = nextCloseParen(close + 2);
        const open = nextOpenParen(close + 2);
        // One level of parentheses inside the address, as in https://x.test/a_(b).
        if (end >= 0 && open >= 0 && open < end) end = nextCloseParen(end + 1);
        if (end >= 0) {
          const href = allowLinks ? safeHref(source.slice(close + 2, end)) : null;
          const label = inline(source.slice(i + 1, close), styles, false, depth + 1) as TextItem[];
          if (href && label.length) out.push({ type: "link", href, content: label });
          else append(out, label);
          i = end + 1;
          continue;
        }
      }
    } else if (ch === "*" && source[i + 1] === "*" && /\S/.test(source[i + 2] ?? "")) {
      let end = nextBold(i + 2);
      for (let k = 0; k < 2 && end >= 0 && source[end + 2] === "*"; k++) end++;
      if (end > i + 2 && /\S/.test(source[end - 1])) {
        append(out, inline(source.slice(i + 2, end), { ...styles, bold: true }, allowLinks, depth + 1));
        i = end + 2;
        continue;
      }
    } else if (ch === "*" && /\S/.test(source[i + 1] ?? "")) {
      const end = nextStar(i + 1);
      if (end > i + 1 && /\S/.test(source[end - 1])) {
        append(out, inline(source.slice(i + 1, end), { ...styles, italic: true }, allowLinks, depth + 1));
        i = end + 1;
        continue;
      }
    }
    push(out, ch, styles);
    i++;
  }
  return out;
}

const LIST = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+(.*)$/;
const BULLET = /^[-*+]/;
const CHECK = /^\[( |x|X)\][ \t]+(.*)$/;
const HEADING = /^#{1,6}[ \t]+(.*)$/;
const FENCE = /^[ \t]*```[ \t]*([^\s`]*)[^`]*$/;
/** BlockNote allows PAGE_LIMITS.nesting levels, so a list item is attached at most that deep. */
const MAX_LIST_DEPTH = PAGE_LIMITS.nesting;

const FENCE_END = /^[ \t]*```[ \t]*$/;

/** A heading's text without the optional closing run of hashes (only when a space precedes it, so `C#` stays). */
function headingText(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === "#") end--;
  return end < text.length && end > 0 && /[ \t]/.test(text[end - 1]) ? text.slice(0, end).trimEnd() : text;
}

const MAX_TABLE_COLUMNS = 50;
const MAX_TABLE_ROWS = 200;
const DELIMITER_CELL = /^:?-+:?$/;

/** The cells of one pipe-table row: outer pipes are optional and `\|` is a literal pipe. */
function tableCells(line: string): string[] {
  const text = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return text.split(/(?<!\\)\|/).map((cell) => cell.replaceAll("\\|", "|").trim());
}

/** A GFM delimiter row (`| --- | :-: |`), which must carry as many cells as the header above it. */
function isDelimiterRow(line: string | undefined, width: number): boolean {
  if (line === undefined || !line.includes("|")) return false;
  const cells = tableCells(line);
  return cells.length === width && cells.every((cell) => DELIMITER_CELL.test(cell));
}

export function markdownToBlocks(markdown: string): PageBlock[] {
  if (markdown.length > PAGE_LIMITS.bytes) throw tooLarge();
  const roots: PageBlock[] = [];
  let count = 0;
  let tableCellCount = 0;
  const make = (type: string, props: Record<string, unknown> | undefined, content: unknown): PageBlock => {
    if (++count > PAGE_LIMITS.blocks) throw tooLarge();
    return { id: `m${count}`, type, ...(props ? { props } : {}), content, children: [] };
  };

  const lines = markdown.split(/\r\n|\r|\n/);
  let stack: { indent: number; block: PageBlock }[] = [];
  // The block whose text is still growing: soft-wrapped lines are joined with a space.
  let pending: { block: PageBlock; raw: string; indent: number; list: boolean } | null = null;
  const flush = () => {
    if (pending) pending.block.content = inline(pending.raw);
    pending = null;
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line.trim()) { flush(); continue; }

    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      while (++n < lines.length && !FENCE_END.test(lines[n])) body.push(lines[n]);
      const text = body.join("\n");
      roots.push(make("codeBlock", fence[1] ? { language: fence[1].slice(0, 40) } : undefined, text ? [{ type: "text", text, styles: {} }] : []));
      stack = [];
      continue;
    }

    if (line.includes("|") && isDelimiterRow(lines[n + 1], tableCells(line).length)) {
      const header = tableCells(line);
      const width = header.length;
      const body: string[][] = [];
      let end = n + 1;
      while (end + 1 < lines.length && lines[end + 1].trim() && lines[end + 1].includes("|")) {
        // A row shorter than the header is padded and a longer one is cut, as GFM does.
        const cells = tableCells(lines[++end]);
        body.push(Array.from({ length: width }, (_, i) => cells[i] ?? ""));
      }
      const rows = [header, ...body];
      // Over the editor's limits the table stays plain text rather than make the whole page unsavable.
      if (width <= MAX_TABLE_COLUMNS && rows.length <= MAX_TABLE_ROWS && tableCellCount + rows.length * width <= PAGE_LIMITS.cells) {
        flush();
        stack = [];
        tableCellCount += rows.length * width;
        roots.push(make("table", undefined, {
          type: "tableContent",
          columnWidths: Array(width).fill(null),
          headerRows: 1,
          rows: rows.map((row) => ({ cells: row.map((cell) => ({ type: "tableCell", props: {}, content: inline(cell) })) })),
        }));
        n = end;
        continue;
      }
    }

    const list = LIST.exec(line);
    if (list) {
      flush();
      const indent = list[1].replaceAll("\t", "    ").length;
      const marker = line.trimStart();
      const check = BULLET.test(marker) ? CHECK.exec(list[2]) : null;
      const block = check
        ? make("checkListItem", { checked: check[1] !== " " }, [])
        : make(BULLET.test(marker) ? "bulletListItem" : "numberedListItem", undefined, []);
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      while (stack.length >= MAX_LIST_DEPTH) stack.pop();
      (stack.length ? stack[stack.length - 1].block.children! : roots).push(block);
      stack.push({ indent, block });
      pending = { block, raw: check ? check[2] : list[2], indent, list: true };
      continue;
    }

    const trimmed = line.trim();
    const heading = HEADING.exec(trimmed);
    if (heading) {
      flush();
      stack = [];
      roots.push(make("heading", { level: Math.min(3, trimmed.match(/^#+/)![0].length) }, inline(headingText(heading[1].trim()))));
      continue;
    }

    const indent = line.length - line.trimStart().length;
    if (pending && (!pending.list || indent > pending.indent)) {
      pending.raw += " " + trimmed;
      continue;
    }
    flush();
    stack = [];
    const block = make("paragraph", undefined, []);
    roots.push(block);
    pending = { block, raw: trimmed, indent, list: false };
  }
  flush();

  const doc = dropMarksOnCode(roots); // code takes no link, bold or italic in the editor
  if (new TextEncoder().encode(JSON.stringify(doc)).length > PAGE_LIMITS.bytes) throw tooLarge();
  return doc;
}
