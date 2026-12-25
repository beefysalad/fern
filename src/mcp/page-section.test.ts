import { BlockNoteEditor } from "@blocknote/core";
import { describe, expect, it } from "vitest";
import { markdownToBlocks } from "@/lib/fern/markdown-blocks";
import { parsePageDoc, type PageBlock } from "@/lib/fern/page-doc";
import { pageSchema } from "@/lib/fern/page-schema";
import { blocksToMarkdown } from "./blocks-to-markdown";
import { replaceSection } from "./page-section";

const text = (value: string, styles: Record<string, unknown> = {}) => ({ type: "text", text: value, styles });
const block = (type: string, content?: unknown, props?: Record<string, unknown>, children: PageBlock[] = []): PageBlock =>
  ({ id: `x${Math.random().toString(36).slice(2)}`, type, ...(props ? { props } : {}), ...(content === undefined ? {} : { content }), children });
const h = (level: number, value: string) => block("heading", [text(value)], { level });
const p = (value: string) => block("paragraph", [text(value)]);

const PAGE = "# Notes\n\nintro\n\n## Plan\n\nold plan\n\n### Task 1\n\n- [ ] one\n\n## After\n\nkeep me\n\n# Last\n\nend";

describe("replaceSection", () => {
  it("replaces a section with its smaller headings and leaves every other block as it was", () => {
    const doc = markdownToBlocks(PAGE);
    const next = replaceSection(doc, "Plan", "new plan\n\n### Task A\n\n- [x] done");
    expect(blocksToMarkdown(next)).toBe("# Notes\n\nintro\n\n## Plan\n\nnew plan\n\n### Task A\n\n- [x] done\n\n## After\n\nkeep me\n\n# Last\n\nend");
    expect(next.slice(0, 3)).toEqual(doc.slice(0, 3));
    expect(next.slice(-4)).toEqual(doc.slice(-4));
    expect(() => parsePageDoc(next)).not.toThrow(); // block ids stay unique
  });

  it("replaces the first and the last section", () => {
    const doc = markdownToBlocks(PAGE);
    expect(blocksToMarkdown(replaceSection(doc, "Last", "bye"))).toMatch(/# Last\n\nbye$/);
    expect(blocksToMarkdown(replaceSection(doc, "Notes", "all"))).toBe("# Notes\n\nall\n\n# Last\n\nend");
  });

  it("fills a section that is empty or holds only blank lines", () => {
    const doc = [h(2, "Plan"), block("paragraph", []), h(2, "After")];
    expect(blocksToMarkdown(replaceSection(doc, "Plan", "text"))).toBe("## Plan\n\ntext\n\n## After");
    expect(blocksToMarkdown(replaceSection([h(1, "Plan")], "Plan", "text"))).toBe("# Plan\n\ntext");
  });

  it("finds a heading by its words, whatever their style", () => {
    const doc = [block("heading", [text("The "), text("plan", { bold: true })], { level: 1 }), p("a")];
    expect(blocksToMarkdown(replaceSection(doc, " The plan ", "b"))).toBe("# The **plan**\n\nb");
  });

  it("refuses a heading that is missing, inside another block, or there twice", () => {
    expect(() => replaceSection([block("toggleListItem", [text("t")], undefined, [h(2, "Plan")])], "Plan", "x")).toThrow("There is no heading with that text at the top level");
    expect(() => replaceSection([p("Plan")], "Plan", "x")).toThrow("There is no heading with that text at the top level");
    expect(() => replaceSection([h(1, "Plan"), h(2, "Plan")], "Plan", "x")).toThrow("More than one heading has that text");
  });

  it("refuses when get_page shows the heading twice, even if one of them is not a heading of its own", () => {
    const nested = block("bulletListItem", [text("item")], undefined, [h(2, "Plan"), p("other plan")]);
    expect(() => replaceSection([nested, h(2, "Plan"), p("a")], "Plan", "x")).toThrow("More than one heading has that text");
    expect(() => replaceSection([p("## Plan"), p("b"), h(2, "Plan"), p("a")], "Plan", "x")).toThrow("More than one heading has that text"); // typed as text
    // Both read as "## *Plan*", although only the first is typed as text and the words differ once read back.
    expect(() => replaceSection([p("## *Plan*"), p("b"), h(2, "*Plan*"), p("a")], "*Plan*", "x")).toThrow("More than one heading has that text");
    expect(() => replaceSection([h(2, "*Plan*"), p("a")], "*Plan*", "x")).not.toThrow();
    expect(() => replaceSection([block("codeBlock", [text("# Plan")]), h(2, "Plan"), p("a")], "Plan", "x")).not.toThrow();
  });

  it("refuses new text that is empty or would start another section", () => {
    const doc = markdownToBlocks(PAGE);
    for (const nothing of [" \n ", "[](https://fern.test/)", "\0", "\u200b", "\u2060 \ufeff", "- \u00ad", "- ", "| |\n| - |", "```\n```"]) expect(() => replaceSection(doc, "Plan", nothing), nothing).toThrow("Give the new text");
    expect(() => replaceSection(doc, "Plan", "## Plan\n\nx")).toThrow("Leave out the heading itself");
    expect(() => replaceSection(doc, "Plan", "x\n\n# Big")).toThrow("Leave out the heading itself");
    expect(() => replaceSection(doc, "Task 1", "#### Deep")).toThrow("Leave out the heading itself"); // level 4 becomes 3
    expect(() => replaceSection(doc, "Plan", "```\n# a comment\n```")).not.toThrow();
  });

  it.each<[string, PageBlock]>([
    ["underline", block("paragraph", [text("u", { underline: true })])],
    ["a text color", block("paragraph", [text("c", { textColor: "red" })])],
    ["a block color", block("paragraph", [text("c")], { backgroundColor: "blue" })],
    ["centered text", block("paragraph", [text("c")], { textAlignment: "center" })],
    ["a toggle", block("toggleListItem", [text("t")])],
    ["a toggle heading", block("heading", [text("t")], { level: 3, isToggleable: true })],
    ["a quote", block("quote", [text("q")])],
    ["a divider", block("divider")],
    ["a line break", block("paragraph", [text("a\nb")])],
    ["a line break at the end", block("paragraph", [text("a\n")])],
    ["highlighted spaces at the end", block("paragraph", [text("a"), text("   ", { backgroundColor: "red" })])],
    ["underlined spaces at the start", block("paragraph", [text("  ", { underline: true }), text("a")])],
    ["only highlighted spaces", block("paragraph", [text("  ", { backgroundColor: "red" })])],
    ["literal stars", block("paragraph", [text("2 *3* 4")])],
    ["blank lines in code", block("codeBlock", [text("a\n\n\nb")])],
    ["a list that starts at 5", block("numberedListItem", [text("a")], { start: 5 })],
    ["text indented under text", block("paragraph", [text("a")], undefined, [p("b")])],
    ["an indented blank line", block("paragraph", [], undefined, [p("b")])],
    ["a colored blank line", block("paragraph", [], { backgroundColor: "red" })],
    ["a table with a set column width", block("table", { type: "tableContent", columnWidths: [120], headerRows: 1, rows: [{ cells: [[text("a")]] }] })],
    ["a merged table cell", block("table", { type: "tableContent", columnWidths: [null, null], headerRows: 1, rows: [{ cells: [{ type: "tableCell", props: { colspan: 2 }, content: [text("a")] }] }] })],
  ])("refuses a section with %s", (_, rich) => {
    expect(() => replaceSection([h(2, "Plan"), p("a"), rich], "Plan", "x")).toThrow("The section has formatting or content that Markdown cannot keep");
    // The same block outside the section is no reason to refuse, and stays as it is.
    expect(replaceSection([h(2, "Plan"), p("a"), h(2, "After"), rich], "Plan", "x").at(-1)).toEqual(rich);
  });

  it("does not mind spaces at the ends of a line, which nobody can see", () => {
    const doc = [h(1, "Plan"), p("typed "), block("bulletListItem", [text("a "), text("b ")]), p("  ")];
    expect(blocksToMarkdown(replaceSection(doc, "Plan", "x"))).toBe("# Plan\n\nx");
  });

  it("does not mind a space that was made bold or italic along with its word", () => {
    const doc = [h(1, "Plan"), block("paragraph", [text("bold ", { bold: true }), text("rest and"), text(" thin", { italic: true }), text(" "), text(" both ", { bold: true, italic: true })])];
    expect(blocksToMarkdown(replaceSection(doc, "Plan", "x"))).toBe("# Plan\n\nx");
  });

  it("refuses when something is indented under the heading", () => {
    const heading = block("heading", [text("Plan")], { level: 1 }, [p("inside")]);
    expect(() => replaceSection([heading], "Plan", "x")).toThrow("The section has formatting or content that Markdown cannot keep");
  });

  it("works on a page that was opened and saved in the real editor", () => {
    const md = "# Plan\n\nSome **bold** and *thin* text, `code` and [a link](https://fern.test/).\n\n- a\n  - b\n\n1. one\n2. two\n\n- [x] done\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n```\nplain\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |";
    const editor = BlockNoteEditor.create({ schema: pageSchema, initialContent: markdownToBlocks(md) as never });
    const saved = parsePageDoc(JSON.parse(JSON.stringify(editor.document)));
    expect(saved[1].props).toMatchObject({ textColor: "default" }); // the editor writes every default out
    expect(blocksToMarkdown(replaceSection(saved, "Plan", "new"))).toBe("# Plan\n\nnew");
  });

  it("stays quick with a very long run of spaces", () => {
    const spaces = " ".repeat(100_000);
    const doc = [h(1, "Plan"), block("paragraph", [text(`a${spaces}b`, { bold: true }), text(`c${spaces}d`)])];
    const start = performance.now();
    replaceSection(doc, "Plan", "x");
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
