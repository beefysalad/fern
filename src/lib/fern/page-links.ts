import type { PageBlock } from "./page-doc";

type Text = { type: "text"; text: string; styles: Record<string, unknown> };
type Link = { type: "link"; href: string; content: Text[] };
type Inline = Text | Link | { type: string };

/** Blocks whose `content` is a list of text and links. Code and tables are left as written. */
const PROSE = new Set(["paragraph", "heading", "bulletListItem", "numberedListItem", "checkListItem", "toggleListItem", "quote"]);
/** The longest link the server accepts. A longer address stays plain text, or the next save would be refused. */
const MAX_HREF = 2048;
const URL_RE = /https?:\/\/[^\s<>"]+/g;

/** Drops punctuation that ends the sentence rather than the address, and a closing bracket with no opening one. */
function trimUrl(raw: string): string {
  let url = raw.replace(/[.,;:!?'"]+$/, "");
  while (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1).replace(/[.,;:!?'"]+$/, "");
  return url;
}

function linkifyText(t: Text): Inline[] {
  if (t.styles.code) return [t];
  const out: Inline[] = [];
  let at = 0;
  for (const m of t.text.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    try { new URL(url); } catch { continue; }
    if (url.length > MAX_HREF) continue;
    if (m.index > at) out.push({ ...t, text: t.text.slice(at, m.index) });
    out.push({ type: "link", href: url, content: [{ ...t, text: url }] });
    at = m.index + url.length;
  }
  if (!out.length) return [t];
  if (at < t.text.length) out.push({ ...t, text: t.text.slice(at) });
  return out;
}

/**
 * Turns web addresses written as plain text into links, so text pasted from somewhere that did not mark them up
 * (a chat, a plain email) still opens with a click. Returns the same blocks when there is nothing to change.
 */
export function linkifyDoc(blocks: PageBlock[]): PageBlock[] {
  let changed = false;
  const next = blocks.map((b) => {
    let block = b;
    if (PROSE.has(b.type) && Array.isArray(b.content)) {
      let touched = false;
      const content = (b.content as Inline[]).flatMap((i) => {
        if (i.type !== "text") return [i];
        const out = linkifyText(i as Text);
        if (out[0] !== i) touched = true; // an untouched item comes back as itself, so a lone address becoming a link counts
        return out;
      });
      if (touched) block = { ...block, content };
    }
    if (b.children?.length) {
      const children = linkifyDoc(b.children);
      if (children !== b.children) block = { ...block, children };
    }
    if (block !== b) changed = true;
    return block;
  });
  return changed ? next : blocks;
}
