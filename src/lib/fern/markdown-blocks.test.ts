import { describe, expect, it } from "vitest";
import { PAGE_LIMITS, parsePageDoc, type PageBlock } from "./page-doc";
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
    expect(shape(valid("> quote\n---\n| a | b |"))).toEqual([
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
    const ok = Array.from({ length: PAGE_LIMITS.blocks }, () => "x").join("\n");
    expect(markdownToBlocks(ok)).toHaveLength(PAGE_LIMITS.blocks);
    const tooMany = Array.from({ length: PAGE_LIMITS.blocks + 1 }, () => "x").join("\n");
    expect(() => markdownToBlocks(tooMany)).toThrow("Page is too large");
  });

  it("throws Page is too large over the byte limit", () => {
    expect(() => markdownToBlocks("x".repeat(PAGE_LIMITS.bytes + 1))).toThrow("Page is too large");
    expect(() => markdownToBlocks("```\n" + "x".repeat(PAGE_LIMITS.bytes) + "\n```")).toThrow("Page is too large");
  });
});
