import { PAGE_LIMITS, type PageBlock } from "./page-doc";

/**
 * A small line-based Markdown reader for agent-written pages. It understands headings, paragraphs (one per
 * non-blank line), bullet / numbered / check lists with indentation, fenced code, and inline bold, italic,
 * code and links. Everything else is kept as plain text. Raw HTML is never interpreted: it is just text.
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

function inline(source: string, styles: Styles = {}, allowLinks = true): Item[] {
  const out: Item[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "`") {
      const end = source.indexOf("`", i + 1);
      if (end > i + 1) { push(out, source.slice(i + 1, end), { ...styles, code: true }); i = end + 1; continue; }
    } else if (ch === "[") {
      const m = /\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/y;
      m.lastIndex = i;
      const found = m.exec(source);
      if (found) {
        const href = allowLinks ? safeHref(found[2]) : null;
        const label = inline(found[1], styles, false) as TextItem[];
        if (href && label.length) out.push({ type: "link", href, content: label });
        else for (const item of label) push(out, item.text, item.styles);
        i += found[0].length;
        continue;
      }
    } else if (ch === "*" && source[i + 1] === "*" && /\S/.test(source[i + 2] ?? "")) {
      let end = source.indexOf("**", i + 2);
      while (end >= 0 && source[end + 2] === "*") end++;
      if (end > i + 2 && /\S/.test(source[end - 1])) {
        append(out, inline(source.slice(i + 2, end), { ...styles, bold: true }, allowLinks));
        i = end + 2;
        continue;
      }
    } else if (ch === "*" && /\S/.test(source[i + 1] ?? "")) {
      const end = source.indexOf("*", i + 1);
      if (end > i + 1 && /\S/.test(source[end - 1])) {
        append(out, inline(source.slice(i + 1, end), { ...styles, italic: true }, allowLinks));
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
const HEADING = /^#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const FENCE = /^[ \t]*```[ \t]*([^\s`]*)[^`]*$/;
/** BlockNote allows PAGE_LIMITS.nesting levels, so a list item is attached at most that deep. */
const MAX_LIST_DEPTH = PAGE_LIMITS.nesting;

export function markdownToBlocks(markdown: string): PageBlock[] {
  const roots: PageBlock[] = [];
  let count = 0;
  const make = (type: string, props: Record<string, unknown> | undefined, content: unknown): PageBlock => {
    if (++count > PAGE_LIMITS.blocks) throw tooLarge();
    return { id: `m${count}`, type, ...(props ? { props } : {}), content, children: [] };
  };

  const lines = markdown.split(/\r\n|\r|\n/);
  let stack: { indent: number; block: PageBlock }[] = [];

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line.trim()) continue;

    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      while (++n < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[n])) body.push(lines[n]);
      const text = body.join("\n");
      roots.push(make("codeBlock", fence[1] ? { language: fence[1].slice(0, 40) } : undefined, text ? [{ type: "text", text, styles: {} }] : []));
      stack = [];
      continue;
    }

    const list = LIST.exec(line);
    if (list) {
      const indent = list[1].replaceAll("\t", "    ").length;
      const rest = list[2];
      const marker = line.trimStart();
      let block: PageBlock;
      const check = BULLET.test(marker) ? CHECK.exec(rest) : null;
      if (check) block = make("checkListItem", { checked: check[1] !== " " }, inline(check[2]));
      else if (BULLET.test(marker)) block = make("bulletListItem", undefined, inline(rest));
      else block = make("numberedListItem", undefined, inline(rest));
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      while (stack.length >= MAX_LIST_DEPTH) stack.pop();
      (stack.length ? stack[stack.length - 1].block.children! : roots).push(block);
      stack.push({ indent, block });
      continue;
    }

    stack = [];
    const heading = HEADING.exec(line.trim());
    if (heading) {
      const level = Math.min(3, line.trim().match(/^#+/)![0].length);
      roots.push(make("heading", { level }, inline(heading[1])));
    } else {
      roots.push(make("paragraph", undefined, inline(line.trim())));
    }
  }

  if (new TextEncoder().encode(JSON.stringify(roots)).length > PAGE_LIMITS.bytes) throw tooLarge();
  return roots;
}
