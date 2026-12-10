import { describe, expect, it } from "vitest";
import { parsePageDoc } from "./page-doc";
import { linkifyDoc } from "./page-links";

const p = (text: string, styles = {}) => ({ id: "b1", type: "paragraph", content: [{ type: "text", text, styles }] });

describe("linkifyDoc", () => {
  it("links an address in brackets without taking the bracket or the full stop", () => {
    const [b] = linkifyDoc([p("Start at anthropic.com/learn (https://www.anthropic.com/learn?via=free). Then go.")]);
    expect(b.content).toEqual([
      { type: "text", text: "Start at anthropic.com/learn (", styles: {} },
      { type: "link", href: "https://www.anthropic.com/learn?via=free", content: [{ type: "text", text: "https://www.anthropic.com/learn?via=free", styles: {} }] },
      { type: "text", text: "). Then go.", styles: {} },
    ]);
  });

  it("keeps brackets that belong to the address and the text's styles", () => {
    const [b] = linkifyDoc([p("see https://en.wikipedia.org/wiki/Fern_(plant) now", { bold: true })]);
    expect((b.content as { href?: string }[])[1].href).toBe("https://en.wikipedia.org/wiki/Fern_(plant)");
    expect((b.content as { content?: { styles: object }[] }[])[1].content![0].styles).toEqual({ bold: true });
  });

  it("links addresses in nested list items, and leaves code, existing links and plain text alone", () => {
    const doc = [
      { id: "l1", type: "bulletListItem", content: [{ type: "text", text: "a", styles: {} }], children: [{ ...p("x https://a.dev y"), id: "l2" }] },
      p("inline code https://a.dev", { code: true }),
      { id: "c1", type: "codeBlock", content: [{ type: "text", text: "https://a.dev", styles: {} }] },
      { id: "k1", type: "paragraph", content: [{ type: "link", href: "https://a.dev", content: [{ type: "text", text: "a", styles: {} }] }] },
    ];
    const out = linkifyDoc(doc);
    expect((out[0].children![0].content as { type: string }[]).map((i) => i.type)).toEqual(["text", "link", "text"]);
    expect(out.slice(1)).toEqual(doc.slice(1));
    const untouched = [p("no links here")];
    expect(linkifyDoc(untouched)).toBe(untouched);
  });

  it("produces a document that still passes page validation", () => {
    expect(() => parsePageDoc(linkifyDoc([p("go to https://example.com/x?y=1.")]))).not.toThrow();
  });
});

describe("linkifyDoc limits and lone addresses", () => {
  it("turns a paragraph that is only an address into a link", () => {
    const [b] = linkifyDoc([p("https://example.com")]);
    expect((b.content as { type: string }[])[0].type).toBe("link");
  });
  it("leaves an address longer than the server accepts as plain text, so the page stays savable", () => {
    const doc = [p("see https://example.com/" + "a".repeat(2100))];
    const out = linkifyDoc(doc);
    expect(out).toBe(doc);
    expect(() => parsePageDoc(out as never)).not.toThrow();
  });
});
