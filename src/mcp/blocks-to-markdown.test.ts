import { describe, expect, it } from "vitest";
import { markdownToBlocks } from "@/lib/fern/markdown-blocks";
import { blocksToMarkdown } from "./blocks-to-markdown";

const SAMPLE = [
  "# Plan",
  "",
  "Some **bold**, *italic* and `code` with a [link](https://example.com/a).",
  "",
  "## Steps",
  "",
  "- first",
  "  - nested",
  "- [ ] open task",
  "- [x] done task",
  "",
  "1. one",
  "2. two",
  "",
  "```ts",
  "const a = 1;",
  "```",
].join("\n");

describe("blocksToMarkdown", () => {
  it("round-trips headings, lists, links and code", () => {
    const blocks = markdownToBlocks(SAMPLE);
    const md = blocksToMarkdown(blocks);
    expect(md).toContain("# Plan");
    expect(md).toContain("[link](https://example.com/a)");
    expect(md).toContain("```ts\nconst a = 1;\n```");
    expect(markdownToBlocks(md)).toEqual(blocks);
  });

  it("degrades unknown blocks to plain text and writes a table as a GFM table", () => {
    const md = blocksToMarkdown([
      { id: "a", type: "mystery", content: [{ type: "text", text: "hello", styles: {} }] },
      { id: "b", type: "table", content: { type: "tableContent", rows: [{ cells: [[{ type: "text", text: "x", styles: {} }], [{ type: "text", text: "y", styles: {} }]] }] } },
      { id: "c", type: "divider" },
      { id: "d", type: "quote", content: [{ type: "text", text: "wise", styles: {} }] },
    ]);
    expect(md).toContain("hello");
    expect(md).toContain("| x | y |\n| --- | --- |");
    expect(md).toContain("---");
    expect(md).toContain("> wise");
  });

  it("round-trips a table, escaping pipes and filling merged cells", () => {
    const md = "| A | B |\n| --- | --- |\n| `c` | a \\| b |";
    const blocks = markdownToBlocks(md);
    expect(blocksToMarkdown(blocks)).toBe(md);
    const merged = blocksToMarkdown([
      { id: "t", type: "table", content: { type: "tableContent", columnWidths: [null, null], headerRows: 1, rows: [
        { cells: [{ type: "tableCell", props: { colspan: 2 }, content: [{ type: "text", text: "wide", styles: {} }] }] },
        { cells: [[{ type: "text", text: "1", styles: {} }], [{ type: "text", text: "2", styles: {} }]] },
      ] } },
    ]);
    expect(merged).toBe("| wide |  |\n| --- | --- |\n| 1 | 2 |");
  });

  it("keeps the spaces of a bold or italic run outside the marks, where Markdown reads them", () => {
    const md = (content: unknown[]) => blocksToMarkdown([{ id: "a", type: "paragraph", content, children: [] }]);
    expect(md([{ type: "text", text: "bold ", styles: { bold: true } }, { type: "text", text: "rest", styles: {} }])).toBe("**bold** rest");
    expect(md([{ type: "text", text: "a", styles: {} }, { type: "text", text: " b ", styles: { bold: true, italic: true } }, { type: "text", text: "c", styles: {} }])).toBe("a ***b*** c");
    expect(md([{ type: "text", text: "a", styles: {} }, { type: "text", text: " ", styles: { bold: true } }, { type: "text", text: "b", styles: {} }])).toBe("a b");
    expect(md([{ type: "text", text: "a", styles: {} }, { type: "text", text: " b ", styles: { code: true } }])).toBe("a` b `");
  });
});
