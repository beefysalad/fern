import type { PageBlock } from "@/lib/fern/page-doc";

type Inline = { type?: string; text?: string; styles?: Record<string, unknown>; href?: string; content?: unknown };

/** The white space before a text, the text itself, and the white space after it. */
export function splitEdges(text: string): [string, string, string] {
  const start = text.length - text.trimStart().length;
  const middle = text.trim();
  return [text.slice(0, start), middle, text.slice(start + middle.length)];
}

function inlineToMarkdown(items: unknown): string {
  if (!Array.isArray(items)) return "";
  return (items as Inline[])
    .map((item) => {
      if (item.type === "link") return `[${inlineToMarkdown(item.content)}](${item.href ?? ""})`;
      let text = item.text ?? inlineToMarkdown(item.content);
      if (!text) return "";
      const s = item.styles ?? {};
      // Markdown reads no emphasis that starts or ends with a space, so those stay outside the marks.
      const [before, middle, after] = s.code ? ["", text, ""] : splitEdges(text);
      text = middle;
      if (!text) return before + after;
      if (s.code) text = "`" + text + "`";
      if (s.italic) text = `*${text}*`;
      if (s.bold) text = `**${text}**`;
      return before + text + after;
    })
    .join("");
}

function plainInline(items: unknown): string {
  if (!Array.isArray(items)) return "";
  return (items as Inline[]).map((i) => i.text ?? plainInline(i.content)).join("");
}

/** A table as a GFM pipe table. The first row is the header, since Markdown has no table without one. */
function tableText(content: unknown): string {
  const rows = (content as { rows?: { cells: unknown[] }[] } | undefined)?.rows ?? [];
  const lines = rows.map((row) => {
    const cells = row.cells.flatMap((c) => {
      const props = Array.isArray(c) ? undefined : (c as { props?: { colspan?: number } }).props;
      const text = inlineToMarkdown(Array.isArray(c) ? c : (c as { content?: unknown }).content)
        .replace(/\s*\n\s*/g, " ").replaceAll("|", "\\|");
      // A merged cell keeps its text in the first column; the columns it covers are left empty.
      return [text, ...Array(Math.max(0, (props?.colspan ?? 1) - 1)).fill("")];
    });
    return `| ${cells.join(" | ")} |`;
  });
  if (!lines.length) return "";
  const columns = Math.max(1, lines[0].split(/(?<!\\)\|/).length - 2);
  return [lines[0], `| ${Array(columns).fill("---").join(" | ")} |`, ...lines.slice(1)].join("\n");
}

function render(blocks: PageBlock[], depth: number, out: string[]) {
  const pad = "  ".repeat(depth);
  let number = 0;
  let prevList = false;
  for (const block of blocks) {
    const list = ["bulletListItem", "numberedListItem", "checkListItem"].includes(block.type);
    number = block.type === "numberedListItem" ? number + 1 : 0;
    const text = inlineToMarkdown(block.content);
    // Lists stay tight; every other block is a paragraph of its own.
    if (out.length && !(list && prevList)) out.push("");
    prevList = list;
    switch (block.type) {
      case "heading": {
        const level = Math.min(3, Math.max(1, Number(block.props?.level) || 1));
        out.push(`${"#".repeat(level)} ${text}`);
        break;
      }
      case "bulletListItem": out.push(`${pad}- ${text}`); break;
      case "numberedListItem": out.push(`${pad}${number}. ${text}`); break;
      case "checkListItem": out.push(`${pad}- [${block.props?.checked ? "x" : " "}] ${text}`); break;
      case "quote": out.push(`> ${text}`); break;
      case "divider": out.push("---"); break;
      case "codeBlock": {
        const lang = typeof block.props?.language === "string" ? block.props.language : "";
        out.push("```" + lang, plainInline(block.content), "```");
        break;
      }
      case "table": out.push(tableText(block.content)); break;
      default: out.push(Array.isArray(block.content) ? text : "");
    }
    if (block.children?.length) {
      if (list) render(block.children, depth + 1, out);
      else { out.push(""); render(block.children, 0, out); }
    }
  }
}

/** Page blocks as Markdown. Block types this reader does not know become plain text. */
export function blocksToMarkdown(doc: PageBlock[]): string {
  const out: string[] = [];
  render(doc, 0, out);
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
