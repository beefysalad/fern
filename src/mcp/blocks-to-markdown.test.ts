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

  it("degrades unknown blocks and tables to plain text", () => {
    const md = blocksToMarkdown([
      { id: "a", type: "mystery", content: [{ type: "text", text: "hello", styles: {} }] },
      { id: "b", type: "table", content: { type: "tableContent", rows: [{ cells: [[{ type: "text", text: "x", styles: {} }], [{ type: "text", text: "y", styles: {} }]] }] } },
      { id: "c", type: "divider" },
      { id: "d", type: "quote", content: [{ type: "text", text: "wise", styles: {} }] },
    ]);
    expect(md).toContain("hello");
    expect(md).toContain("x | y");
    expect(md).toContain("---");
    expect(md).toContain("> wise");
  });
});
