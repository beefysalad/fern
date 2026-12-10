import { describe, expect, it } from "vitest";
import { BlockNoteEditor } from "@blocknote/core";
import { PAGE_LIMITS, PageDocError, docToPlainText, clampHeadings, dropMarksOnCode, dropUnknownColors, pageTitleSchema, parsePageDoc, previewOf } from "./page-doc";

const props = { backgroundColor: "default", textColor: "default", textAlignment: "left" };
const para = (id: string, text: string, children: unknown[] = []) => ({ id, type: "paragraph", props, content: [{ type: "text", text, styles: {} }], children });
const bad = (doc: unknown) => expect(() => parsePageDoc(doc)).toThrow(PageDocError);

describe("parsePageDoc", () => {
  it("accepts what a real editor produces", () => {
    const real = BlockNoteEditor.create().document; // The editor's own empty document.
    expect(parsePageDoc(real)).toHaveLength(1);
    expect(parsePageDoc([])).toEqual([]);
  });

  it("accepts every v1 block type, with nesting, links, styles and a table", () => {
    const doc = [
      { id: "h", type: "heading", props: { ...props, level: 2, isToggleable: false }, content: [{ type: "text", text: "Goals", styles: { bold: true, textColor: "red" } }], children: [] },
      para("p", "Hello", [para("p2", "Nested")]),
      { id: "b", type: "bulletListItem", props, content: [{ type: "link", href: "https://fern.test/x?a=1", content: [{ type: "text", text: "link", styles: {} }] }], children: [] },
      { id: "n", type: "numberedListItem", props: { ...props, start: 3 }, content: [], children: [] },
      { id: "c", type: "checkListItem", props: { ...props, checked: true }, content: [{ type: "text", text: "done", styles: { strike: true } }], children: [] },
      { id: "t", type: "toggleListItem", props, content: [], children: [para("t2", "inside")] },
      { id: "q", type: "quote", props: { backgroundColor: "default", textColor: "default" }, content: [{ type: "text", text: "wise", styles: {} }], children: [] },
      { id: "k", type: "codeBlock", props: { language: "ts" }, content: [{ type: "text", text: "const a = 1", styles: {} }], children: [] },
      { id: "d", type: "divider", props: {}, children: [] },
      { id: "tb", type: "table", props: { textColor: "default" }, content: { type: "tableContent", columnWidths: [null, 120], rows: [
        { cells: [{ type: "tableCell", props: { ...props, colspan: 1, rowspan: 1 }, content: [{ type: "text", text: "A", styles: {} }] }, [{ type: "text", text: "B", styles: {} }]] },
        { cells: [[{ type: "text", text: "C", styles: {} }], [{ type: "text", text: "D", styles: {} }]] },
      ] }, children: [] },
    ];
    expect(parsePageDoc(doc)).toHaveLength(10);
  });

  it("only allows blocks the editor offers in v1", () => {
    bad([{ id: "i", type: "image", props: { url: "https://x.test/a.png" }, children: [] }]);
    bad([{ id: "v", type: "video", props: {}, children: [] }]);
    bad([{ id: "x", type: "script", children: [] }]);
  });

  it("rejects unsafe links and unknown keys", () => {
    for (const href of ["javascript:alert(1)", "data:text/html,hi", "vbscript:x", "//evil.test", "not a url"]) {
      bad([{ id: "a", type: "paragraph", props, content: [{ type: "link", href, content: [] }], children: [] }]);
    }
    bad([{ id: "a", type: "paragraph", props, content: [], children: [], onclick: "x" }]);
    bad([{ id: "a", type: "paragraph", props: { ...props, evil: 1 }, content: [], children: [] }]);
    bad([{ id: "a", type: "paragraph", props, content: [{ type: "text", text: "x", styles: { bold: "yes" } }], children: [] }]);
    bad([{ id: "a", type: "heading", props: { ...props, level: 5 }, content: [], children: [] }]);
    bad([{ id: "a", type: "paragraph", props: { ...props, textColor: "#ff0000" }, content: [], children: [] }]);
  });

  it("rejects duplicate ids, bad ids and non-arrays", () => {
    bad([para("same", "a"), para("same", "b")]);
    bad([para("has space", "a")]);
    bad([para("", "a")]);
    bad({ not: "a list" });
    bad([null]);
  });

  it("limits nesting, block count, size and table shape", () => {
    const nested = (levels: number) => {
      let deep: unknown[] = [];
      for (let i = levels; i > 0; i--) deep = [para(`d${i}`, "x", deep)];
      return deep;
    };
    expect(() => parsePageDoc(nested(PAGE_LIMITS.nesting))).not.toThrow(); // exactly the limit is allowed
    bad(nested(PAGE_LIMITS.nesting + 1));
    bad(Array.from({ length: PAGE_LIMITS.blocks + 1 }, (_, i) => para(`b${i}`, "")));
    bad([para("big", "x".repeat(PAGE_LIMITS.bytes))]);
    const uneven = { id: "t", type: "table", props: {}, content: { type: "tableContent", columnWidths: [null, null], rows: [{ cells: [[], []] }, { cells: [[]] }] }, children: [] };
    bad([uneven]);
    const huge = { id: "t", type: "table", props: {}, content: { type: "tableContent", columnWidths: [], rows: Array.from({ length: 50 }, () => ({ cells: Array.from({ length: 50 }, () => []) })) }, children: [] };
    bad([huge]);
  });

  it("stays in step with the editor's own block list", () => {
    const real = Object.keys(BlockNoteEditor.create().schema.blockSpecs);
    for (const type of ["paragraph", "heading", "bulletListItem", "numberedListItem", "checkListItem", "toggleListItem", "quote", "codeBlock", "divider", "table"]) {
      expect(real).toContain(type);
    }
    const heading = BlockNoteEditor.create().schema.blockSpecs.heading.config.propSchema;
    for (const key of ["level", "isToggleable", "textColor", "backgroundColor", "textAlignment"]) expect(Object.keys(heading)).toContain(key);
  });
});

describe("docToPlainText and previewOf", () => {
  it("reads headings, lists, to-dos, links, tables, toggles and nesting", () => {
    const doc = parsePageDoc([
      { id: "h", type: "heading", props: { ...props, level: 1 }, content: [{ type: "text", text: "Plan", styles: {} }], children: [] },
      { id: "t", type: "toggleListItem", props, content: [{ type: "text", text: "More", styles: {} }], children: [para("p", "inside")] },
      { id: "l", type: "bulletListItem", props, content: [{ type: "link", href: "https://fern.test", content: [{ type: "text", text: "site", styles: {} }] }], children: [] },
      { id: "tb", type: "table", props: {}, content: { type: "tableContent", columnWidths: [null], rows: [{ cells: [[{ type: "text", text: "cell", styles: {} }]] }] }, children: [] },
    ]);
    expect(docToPlainText(doc)).toBe("Plan More inside site cell");
    expect(docToPlainText([])).toBe("");
  });

  it("cuts to the stored limit and builds short previews", () => {
    expect(docToPlainText(parsePageDoc([para("a", "word ".repeat(10_000))])).length).toBeLessThanOrEqual(PAGE_LIMITS.plainText);
    expect(previewOf("short")).toBe("short");
    expect(previewOf("alpha beta gamma delta", 12)).toBe("alpha beta…");
  });
});

describe("pageTitleSchema", () => {
  it("collapses whitespace and caps length", () => {
    expect(pageTitleSchema.parse("  Q1   notes \n")).toBe("Q1 notes");
    expect(pageTitleSchema.safeParse("x".repeat(201)).success).toBe(false);
    expect(pageTitleSchema.parse("")).toBe("");
  });
});

describe("dropMarksOnCode", () => {
  const t = (text: string, styles: Record<string, true>) => ({ type: "text", text, styles });
  it("keeps only the code mark on code text, also in nested blocks", () => {
    const doc = [{ id: "a", type: "paragraph", content: [t("x", { bold: true, code: true }), { type: "link", href: "https://a.test", content: [t("y", { italic: true, code: true })] }], children: [{ id: "b", type: "paragraph", content: [t("z", { code: true, bold: true })], children: [] }] }] as never;
    const out = dropMarksOnCode(doc) as never as { content: { styles?: unknown; content?: { styles: unknown }[] }[]; children: { content: { styles: unknown }[] }[] }[];
    expect(out[0].content[0].styles).toEqual({ code: true });
    expect(out[0].content[1].styles).toEqual({ code: true }); // the link around code is unwrapped
    expect(out[0].children[0].content[0].styles).toEqual({ code: true });
  });
  it("unwraps code from links and yields a document the real editor accepts", () => {
    const link = (...content: unknown[]) => ({ type: "link", href: "https://a.test", content });
    const doc = [
      { id: "a", type: "paragraph", props, content: [link(t("x", { code: true })), link(t("a", { bold: true }), t("b", { bold: true, code: true }), t("c", {}))], children: [] },
      { id: "t", type: "table", props: {}, content: { type: "tableContent", rows: [{ cells: [{ type: "tableCell", props: {}, content: [t("q", { bold: true, code: true })] }] }] }, children: [] },
    ] as never;
    const out = dropMarksOnCode(doc) as never as { content: Record<string, unknown>[] }[];
    expect(out[0].content).toEqual([
      t("x", { code: true }),
      link(t("a", { bold: true })), t("b", { code: true }), link(t("c", {})),
    ]);
    expect(() => BlockNoteEditor.create({ initialContent: dropMarksOnCode(doc) as never })).not.toThrow();
    expect(() => BlockNoteEditor.create({ initialContent: doc })).toThrow(); // the input really was unopenable
  });
  it("returns the same object when nothing needs changing", () => {
    const doc = [{ id: "a", type: "paragraph", content: [t("x", { bold: true }), t("y", { code: true })], children: [] }] as never;
    expect(dropMarksOnCode(doc)).toBe(doc);
  });
});

describe("tables the editor can open", () => {
  const cellOf = (extra = {}) => ({ type: "tableCell", props: extra, content: [] });
  const table = (rows: unknown[][]) => ({ id: "t", type: "table", props: {}, content: { type: "tableContent", columnWidths: [], rows: rows.map((cells) => ({ cells })) }, children: [] });

  it("refuses a table with no rows, and spans that run off the table or overlap", () => {
    bad([{ id: "t", type: "table", props: {} }]);
    bad([table([[cellOf({ rowspan: 2 })]])]); // one row, but the cell wants two
    bad([table([[cellOf({ rowspan: 1 }), cellOf()], [cellOf()]])]); // an explicit span of 1 no longer skips the width check
    bad([table([[cellOf({ rowspan: 2 }), cellOf()], [cellOf(), cellOf()]])]); // the second row has one cell too many
  });

  it("refuses a table whose merged columns pass the 50 the editor keeps", () => {
    bad([table([[cellOf({ colspan: 50 }), cellOf()]])]);
    expect(() => parsePageDoc([table([[cellOf({ colspan: 49 }), cellOf()]])])).not.toThrow();
  });

  it("accepts merged cells that fill the grid, and the real editor opens them", () => {
    const merged = [table([[cellOf({ rowspan: 2 }), cellOf({ colspan: 2 })], [cellOf(), cellOf()]])];
    expect(() => parsePageDoc(merged)).not.toThrow();
    expect(() => BlockNoteEditor.create({ initialContent: merged as never })).not.toThrow();
  });
});

describe("dropUnknownColors", () => {
  it("turns a colour Fern does not hold into the default, in block props and text styles, and leaves known ones", () => {
    const doc = [{ id: "a", type: "paragraph", props: { textColor: "rgb(255, 0, 0)", backgroundColor: "blue" }, content: [{ type: "text", text: "x", styles: { textColor: "#f00", bold: true } }, { type: "text", text: "y", styles: { textColor: "green" } }], children: [] }] as never;
    const out = dropUnknownColors(doc) as never as { props: Record<string, string>; content: { styles: Record<string, unknown> }[] }[];
    expect(out[0].props).toEqual({ textColor: "default", backgroundColor: "blue" });
    expect(out[0].content[0].styles).toEqual({ bold: true });
    expect(out[0].content[1].styles).toEqual({ textColor: "green" });
  });
  it("returns the same object when every colour is known", () => {
    const doc = [{ id: "a", type: "paragraph", props: { textColor: "default" }, content: [], children: [] }] as never;
    expect(dropUnknownColors(doc)).toBe(doc);
  });
});

describe("clampHeadings", () => {
  it("makes a pasted level 4 to 6 heading level 3, in nested blocks too, and leaves the rest", () => {
    const h = (level: number, children: unknown[] = []) => ({ id: "h" + level, type: "heading", props: { level }, content: [], children });
    const out = clampHeadings([h(4, [h(6)]), h(2)] as never) as never as { props: { level: number }; children: { props: { level: number } }[] }[];
    expect(out[0].props.level).toBe(3);
    expect(out[0].children[0].props.level).toBe(3);
    expect(out[1].props.level).toBe(2);
    expect(() => parsePageDoc(out as never)).not.toThrow();
  });
  it("returns the same object when every level is 1 to 3", () => {
    const doc = [{ id: "a", type: "heading", props: { level: 3 }, content: [], children: [] }] as never;
    expect(clampHeadings(doc)).toBe(doc);
  });
});
