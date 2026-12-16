import { describe, expect, it } from "vitest";
import { PAGE_LIMITS, parsePageDoc, type PageBlock } from "./page-doc";
import { BlockNoteEditor } from "@blocknote/core";
import { markdownToBlocks } from "./markdown-blocks";

const t = (text: string, styles: Record<string, true> = {}) => ({ type: "text", text, styles });
/** Strips ids so cases compare on shape. */
const shape = (blocks: PageBlock[]): unknown[] =>
  blocks.map((block) => { const { id, children, ...rest } = block; void id; return { ...rest, children: shape(children ?? []) }; });
const valid = (md: string) => {
  const blocks = markdownToBlocks(md);
  expect(() => parsePageDoc(blocks)).not.toThrow();
  return blocks;
};

describe("markdownToBlocks", () => {
  it("returns [] for an empty string", () => {
    expect(markdownToBlocks("")).toEqual([]);
    expect(markdownToBlocks("\n\n  \n")).toEqual([]);
  });

  it.each([
    ["# A", 1, "A"],
    ["## B", 2, "B"],
    ["### C", 3, "C"],
    ["#### D", 3, "D"],
    ["###### E", 3, "E"],
  ])("heading %s", (md, level, text) => {
    expect(shape(valid(md))).toEqual([{ type: "heading", props: { level }, content: [t(text)], children: [] }]);
  });

  it("paragraph", () => {
    expect(shape(valid("Hello there"))).toEqual([{ type: "paragraph", content: [t("Hello there")], children: [] }]);
  });

  it("heading plus two bullets", () => {
    const blocks = valid("# A\n\n- one\n- two");
    expect(shape(blocks)).toEqual([
      { type: "heading", props: { level: 1 }, content: [t("A")], children: [] },
      { type: "bulletListItem", content: [t("one")], children: [] },
      { type: "bulletListItem", content: [t("two")], children: [] },
    ]);
  });

  it("numbered and check items", () => {
    expect(shape(valid("1. a\n2) b\n- [ ] todo\n- [x] done\n* [X] also"))).toEqual([
      { type: "numberedListItem", content: [t("a")], children: [] },
      { type: "numberedListItem", content: [t("b")], children: [] },
      { type: "checkListItem", props: { checked: false }, content: [t("todo")], children: [] },
      { type: "checkListItem", props: { checked: true }, content: [t("done")], children: [] },
      { type: "checkListItem", props: { checked: true }, content: [t("also")], children: [] },
    ]);
  });

  it("keeps nested list children inside the parent", () => {
    const blocks = valid("- a\n  - b\n    - c\n  - d\n- e");
    expect(shape(blocks)).toEqual([
      {
        type: "bulletListItem", content: [t("a")],
        children: [
          { type: "bulletListItem", content: [t("b")], children: [{ type: "bulletListItem", content: [t("c")], children: [] }] },
          { type: "bulletListItem", content: [t("d")], children: [] },
        ],
      },
      { type: "bulletListItem", content: [t("e")], children: [] },
    ]);
  });

  it("clamps absurd nesting to the allowed depth", () => {
    const md = Array.from({ length: 20 }, (_, i) => `${"  ".repeat(i)}- x`).join("\n");
    expect(() => parsePageDoc(markdownToBlocks(md))).not.toThrow();
  });

  it("fenced code blocks, with and without language, kept literal", () => {
    expect(shape(valid("```ts\nconst a = 1;\n# not a heading\n\n- not a list\n```\nafter"))).toEqual([
      { type: "codeBlock", props: { language: "ts" }, content: [t("const a = 1;\n# not a heading\n\n- not a list")], children: [] },
      { type: "paragraph", content: [t("after")], children: [] },
    ]);
    expect(shape(valid("```\nx\n```"))[0]).toMatchObject({ type: "codeBlock", content: [t("x")] });
    expect(shape(valid("```\n```"))[0]).toMatchObject({ type: "codeBlock", content: [] });
    expect(shape(valid("```js\nunterminated"))[0]).toMatchObject({ type: "codeBlock", content: [t("unterminated")] });
  });

  it("inline bold, italic, code and nesting", () => {
    expect(shape(valid("a **b** *c* `d` **e *f***"))).toEqual([
      {
        type: "paragraph", children: [],
        content: [t("a "), t("b", { bold: true }), t(" "), t("c", { italic: true }), t(" "), t("d", { code: true }), t(" "), t("e ", { bold: true }), t("f", { bold: true, italic: true })],
      },
    ]);
  });

  it("does not interpret markup inside code spans, and leaves unmatched markers alone", () => {
    expect(shape(valid("`**x**` and 2 * 3 and **open"))[0]).toMatchObject({
      content: [t("**x**", { code: true }), t(" and 2 * 3 and **open")],
    });
  });

  it("links: http, https and mailto only", () => {
    expect(shape(valid("[ok](https://example.com)"))[0]).toMatchObject({
      content: [{ type: "link", href: "https://example.com", content: [t("ok")] }],
    });
    expect(shape(valid("[m](mailto:a@b.co) [h](http://x.test/a?b=1)"))[0]).toMatchObject({
      content: [{ type: "link", href: "mailto:a@b.co" }, t(" "), { type: "link", href: "http://x.test/a?b=1" }],
    });
  });

  it("unsafe or malformed links become plain label text", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,hi", "vbscript:x", "ftp://x.test", "/relative", "JaVaScRiPt:alert(1)", " javascript:alert(1)"]) {
      const [block] = valid(`[x](${url})`);
      expect(block.content).toEqual([t("x")]);
    }
    expect(valid(`[x](https://a.test/${"a".repeat(2100)})`)[0].content).toEqual([t("x")]);
  });

  it("code inside bold or italic keeps only the code mark, which is all the editor allows on code", () => {
    expect(shape(valid("**a `b` c** *`d`*"))[0]).toMatchObject({
      content: [t("a ", { bold: true }), t("b", { code: true }), t(" c", { bold: true }), t(" "), t("d", { code: true })],
    });
  });

  it("everything the importer writes opens in the real editor, code in links included", () => {
    for (const md of ["[`x`](https://a.test)", "[**`x`**](https://a.test)", "[a `b` c](https://a.test)", "**`x`** *`y`*", "| a |\n|---|\n| `**b**` |"]) {
      expect(() => BlockNoteEditor.create({ initialContent: valid(md) as never }), md).not.toThrow();
    }
  });

  it("bold inside a link label keeps its style", () => {
    expect(shape(valid("[**hi**](https://a.test)"))[0]).toMatchObject({
      content: [{ type: "link", href: "https://a.test", content: [t("hi", { bold: true })] }],
    });
  });

  it("keeps raw HTML as literal text", () => {
    expect(shape(valid("<script>alert(1)</script>"))).toEqual([
      { type: "paragraph", content: [t("<script>alert(1)</script>")], children: [] },
    ]);
    expect(shape(valid("- <img src=x onerror=alert(1)>"))[0]).toMatchObject({ content: [t("<img src=x onerror=alert(1)>")] });
  });

  it("anything else becomes a plain paragraph", () => {
    expect(shape(valid("> quote\n\n---\n\n| a | b |"))).toEqual([
      { type: "paragraph", content: [t("> quote")], children: [] },
      { type: "paragraph", content: [t("---")], children: [] },
      { type: "paragraph", content: [t("| a | b |")], children: [] },
    ]);
  });

  it("handles CRLF and gives unique ids", () => {
    const blocks = valid("# A\r\n\r\n- one\r\n- two\r\n");
    expect(blocks).toHaveLength(3);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(3);
  });

  it("throws Page is too large over the block limit", () => {
    const ok = Array.from({ length: PAGE_LIMITS.blocks }, () => "x").join("\n\n");
    expect(markdownToBlocks(ok)).toHaveLength(PAGE_LIMITS.blocks);
    const tooMany = Array.from({ length: PAGE_LIMITS.blocks + 1 }, () => "x").join("\n\n");
    expect(() => markdownToBlocks(tooMany)).toThrow("Page is too large");
  });

  it("throws Page is too large over the byte limit", () => {
    expect(() => markdownToBlocks("x".repeat(PAGE_LIMITS.bytes + 1))).toThrow("Page is too large");
    expect(() => markdownToBlocks("```\n" + "x".repeat(PAGE_LIMITS.bytes) + "\n```")).toThrow("Page is too large");
  });

  it("joins soft-wrapped lines into one paragraph until a blank line or another block", () => {
    expect(shape(valid("one\ntwo\n  three\n\nfour\n# H\nfive\n- item\nsix"))).toEqual([
      { type: "paragraph", content: [t("one two three")], children: [] },
      { type: "paragraph", content: [t("four")], children: [] },
      { type: "heading", props: { level: 1 }, content: [t("H")], children: [] },
      { type: "paragraph", content: [t("five")], children: [] },
      { type: "bulletListItem", content: [t("item")], children: [] },
      { type: "paragraph", content: [t("six")], children: [] },
    ]);
  });

  it("appends an indented continuation line to the list item", () => {
    expect(shape(valid("- a\n  more\n  - b\n    deeper\n1. n\n\tcont"))).toEqual([
      { type: "bulletListItem", content: [t("a more")], children: [{ type: "bulletListItem", content: [t("b deeper")], children: [] }] },
      { type: "numberedListItem", content: [t("n cont")], children: [] },
    ]);
  });

  it("keeps a hash that is part of the heading text", () => {
    expect(shape(valid("# C#"))[0]).toMatchObject({ content: [t("C#")] });
    expect(shape(valid("## Title ##"))[0]).toMatchObject({ content: [t("Title")] });
    expect(shape(valid("## a#"))[0]).toMatchObject({ content: [t("a#")] });
  });

  it("rejects input over the byte cap before parsing", () => {
    expect(() => markdownToBlocks("x".repeat(PAGE_LIMITS.bytes + 1))).toThrow("Page is too large");
  });

  describe("pathological input stays fast", () => {
    const size = 250_000;
    const rep = (unit: string) => unit.repeat(Math.floor(size / unit.length));
    it.each([
      ["open brackets", rep("[")],
      ["unclosed links", rep("[a](")],
      ["lone stars", rep("*a ")],
      ["star run", rep("*")],
      ["backtick and space", rep("` ")],
      ["spaces then text", "# a" + " ".repeat(size) + "b"],
      ["many such lines", Array.from({ length: 4 }, () => rep("[a](")).join("\n").slice(0, PAGE_LIMITS.bytes)],
    ])("%s", (_name, md) => {
      const started = performance.now();
      let blocks: PageBlock[] = [];
      try { blocks = markdownToBlocks(md); } catch (error) { expect((error as Error).message).toBe("Page is too large"); }
      expect(performance.now() - started).toBeLessThan(2000);
      expect(() => parsePageDoc(blocks)).not.toThrow();
    });
  });

  describe("tables", () => {
    const cellText = (c: unknown) => (c as { content: { text: string }[] }).content.map((i) => i.text).join("");
    const grid = (b: PageBlock) =>
      (b.content as { rows: { cells: unknown[] }[] }).rows.map((r) => r.cells.map(cellText));

    it("turns a GFM pipe table into a table block with a header row", () => {
      const blocks = valid("Plain table:\n\n| A | B |\n|---|---|\n| one | two |\n| three | four |\n");
      expect(blocks.map((b) => b.type)).toEqual(["paragraph", "table"]);
      const table = blocks[1];
      expect((table.content as { headerRows: number }).headerRows).toBe(1);
      expect(grid(table)).toEqual([["A", "B"], ["one", "two"], ["three", "four"]]);
    });

    it("keeps inline formatting, escaped pipes and pads or trims ragged rows", () => {
      const [table] = valid("| H1 | H2 |\n| :-- | --: |\n| `code` | a \\| b |\n| only |\n| x | y | extra |");
      expect(grid(table)).toEqual([["H1", "H2"], ["code", "a | b"], ["only", ""], ["x", "y"]]);
      const cell = (table.content as { rows: { cells: { content: { styles: Record<string, true> }[] }[] }[] }).rows[1].cells[0];
      expect(cell.content[0].styles).toEqual({ code: true });
    });

    it("ends the table at a blank line and keeps what follows", () => {
      const blocks = valid("| A |\n|---|\n| 1 |\n\nafter\n- item");
      expect(blocks.map((b) => b.type)).toEqual(["table", "paragraph", "bulletListItem"]);
    });

    it("does not treat pipes without a delimiter row as a table", () => {
      expect(valid("a | b\nc | d").map((b) => b.type)).toEqual(["paragraph"]);
      expect(valid("| a | b |").map((b) => b.type)).toEqual(["paragraph"]);
    });

    it("falls back to text for a table too wide or too long for the editor", () => {
      const wide = "|" + Array(51).fill(" a ").join("|") + "|\n|" + Array(51).fill("---").join("|") + "|\n";
      expect(valid(wide).some((b) => b.type === "table")).toBe(false);
      const long = "| A |\n|---|\n" + Array(200).fill("| x |").join("\n");
      expect(valid(long).some((b) => b.type === "table")).toBe(false);
    });
  });
});
