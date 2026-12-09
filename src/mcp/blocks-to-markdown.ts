import type { PageBlock } from "@/lib/fern/page-doc";

type Inline = { type?: string; text?: string; styles?: Record<string, unknown>; href?: string; content?: unknown };

function inlineToMarkdown(items: unknown): string {
  if (!Array.isArray(items)) return "";
  return (items as Inline[])
    .map((item) => {
      if (item.type === "link") return `[${inlineToMarkdown(item.content)}](${item.href ?? ""})`;
      let text = item.text ?? inlineToMarkdown(item.content);
      if (!text) return "";
      const s = item.styles ?? {};
      if (s.code) text = "`" + text + "`";
      if (s.italic) text = `*${text}*`;
      if (s.bold) text = `**${text}**`;
      return text;
    })
    .join("");
}

function plainInline(items: unknown): string {
  if (!Array.isArray(items)) return "";
  return (items as Inline[]).map((i) => i.text ?? plainInline(i.content)).join("");
}

function tableText(content: unknown): string {
  const rows = (content as { rows?: { cells: unknown[] }[] } | undefined)?.rows ?? [];
  return rows
    .map((row) => row.cells.map((c) => plainInline(Array.isArray(c) ? c : (c as { content?: unknown }).content)).join(" | "))
    .join("\n");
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
