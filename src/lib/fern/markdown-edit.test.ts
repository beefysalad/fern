import { describe, expect, it } from "vitest";
import { applyFormat, type Format } from "./markdown-edit";

/** `«` and `»` mark the selection, so a case reads like the textarea. */
function run(marked: string, format: Format): string {
  const from = marked.indexOf("«");
  const to = marked.indexOf("»") - 1;
  const out = applyFormat(marked.replace(/[«»]/g, ""), from, to, format);
  return `${out.text.slice(0, out.from)}«${out.text.slice(out.from, out.to)}»${out.text.slice(out.to)}`;
}

describe("applyFormat: bold, italic and code", () => {
  it.each([
    ["bold", "a «word» b", "a **«word»** b"],
    ["italic", "a «word» b", "a *«word»* b"],
    ["code", "a «word» b", "a `«word»` b"],
  ] as const)("%s wraps the selection and removes it again", (format, plain, formatted) => {
    expect(run(plain, format)).toBe(formatted);
    expect(run(formatted, format)).toBe(plain);
  });
  it("removes it when the marks were selected too", () => {
    expect(run("a «**word**» b", "bold")).toBe("a «word» b");
    expect(run("«`x`»", "code")).toBe("«x»");
  });
  it("tells bold from italic", () => {
    expect(run("**«word»**", "italic")).toBe("***«word»***");
    expect(run("***«word»***", "italic")).toBe("**«word»**");
    expect(run("***«word»***", "bold")).toBe("*«word»*");
    expect(run("*«word»*", "bold")).toBe("***«word»***");
    expect(run("«**word**»", "italic")).toBe("*«**word**»*");
  });
  it("leaves spaces at the ends outside the marks", () => {
    expect(run("«word »next", "bold")).toBe("**«word»** next");
  });
  it("puts the cursor between the marks of an empty selection, and takes them back", () => {
    expect(run("a «»", "bold")).toBe("a **«»**");
    expect(run("a **«»**", "bold")).toBe("a «»");
    expect(run("«»", "italic")).toBe("*«»*");
    expect(run("«»", "code")).toBe("`«»`");
  });
});

describe("applyFormat: lines", () => {
  it.each([
    ["heading", "## "],
    ["list", "- "],
    ["step", "- [ ] "],
  ] as const)("%s goes at the start of the line, from the middle of it", (format, prefix) => {
    expect(run("one\ntw«»o\nthree", format)).toBe(`one\n${prefix}tw«»o\nthree`);
  });
  it("applies to every selected line, keeping the same words selected", () => {
    expect(run("o«ne\ntwo\nthr»ee\nfour", "list")).toBe("- o«ne\n- two\n- thr»ee\nfour");
  });
  it("leaves out a line the selection only reaches the start of", () => {
    expect(run("«one\n»two", "list")).toBe("- «one\n»two");
  });
  it("skips blank lines in a selection, but marks a blank line on its own", () => {
    expect(run("«a\n\nb»", "step")).toBe("- [ ] «a\n\n- [ ] b»");
    expect(run("a\n«»", "step")).toBe("a\n- [ ] «»");
  });
  it("removes the mark when every selected line has it", () => {
    expect(run("- [ ] «a\n- [x] b»", "step")).toBe("«a\nb»");
    expect(run("## Ti«»tle", "heading")).toBe("Ti«»tle");
  });
  it("replaces another line mark instead of stacking", () => {
    expect(run("- [ ] a«»", "list")).toBe("- a«»");
    expect(run("- a«»", "step")).toBe("- [ ] a«»");
    expect(run("«- [x] a\nb»", "step")).toBe("- [x] «a\n- [ ] b»");
  });
  it("keeps the indent of a nested line", () => {
    expect(run("  a«»", "list")).toBe("  - a«»");
  });
});

describe("applyFormat: link", () => {
  it("wraps the words and keeps them selected", () => {
    expect(run("see «the docs» now", "link")).toBe("see [«the docs»]() now");
  });
  it("puts the cursor in the label when nothing is selected", () => {
    expect(run("«»", "link")).toBe("[«»]()");
  });
});

describe("applyFormat: numbered steps and quotes", () => {
  it.each(["1.", "1)", "-", "*", "+"])("knows a step after %s", (marker) => {
    expect(run(`${marker} [ ] a«»`, "step")).toBe("a«»");
    expect(run(`${marker} [x] a«»`, "list")).toBe("- a«»");
  });
  it("leaves a numbered step alone when marking the lines around it", () => {
    expect(run("«1. [x] a\nb»", "step")).toBe("1. [x] «a\n- [ ] b»");
  });
  it("puts the mark after a quote prefix", () => {
    expect(run("> a«»", "list")).toBe("> - a«»");
    expect(run("> > «a\n> > b»", "step")).toBe("> > - [ ] «a\n> > - [ ] b»");
    expect(run("> - a«»", "list")).toBe("> a«»");
  });
});

describe("applyFormat: marks selected with other marks inside", () => {
  it("removes the outer mark", () => {
    expect(run("«**a *b* c**»", "bold")).toBe("«a *b* c»");
    expect(run("«*a **b** c*»", "italic")).toBe("«a **b** c»");
    expect(run("«**a *b***»", "bold")).toBe("«a *b*»");
  });
  it("does not take two runs for one", () => {
    expect(run("«**a** and **b**»", "bold")).toBe("**«**a** and **b**»**");
    expect(run("«*a* and *b*»", "italic")).toBe("*«*a* and *b*»*");
  });
});

describe("applyFormat: code around backticks", () => {
  it.each([
    ["«a ` b»", "``«a ` b»``"],
    ["«a `` b»", "```«a `` b»```"],
    ["«`tick»", "`` «`tick» ``"],
    ["«`x` and `y`»", "`` «`x` and `y`» ``"],
  ])("fences %s and removes the fence again", (plain, formatted) => {
    expect(run(plain, "code")).toBe(formatted);
    expect(run(formatted, "code")).toBe(plain);
  });
  it("removes a longer fence that was selected too", () => {
    expect(run("«``a ` b``»", "code")).toBe("«a ` b»");
    expect(run("«`` `tick ``»", "code")).toBe("«`tick»");
  });
  it("does not take the spans on either side for its own", () => {
    expect(run("`a` «word» `b`", "code")).toBe("`a` `«word»` `b`");
  });
});

describe("applyFormat: whole and several lines", () => {
  it.each([
    ["bold", "**"],
    ["italic", "*"],
    ["code", "`"],
  ] as const)("%s marks each line's text, and removes it again", (format, m) => {
    const plain = "- «one\n\n1. [ ] two\n> three»";
    const formatted = `- ${m}«one${m}\n\n1. [ ] ${m}two${m}\n> ${m}three»${m}`;
    expect(run("«- one\n\n1. [ ] two\n> three»", format)).toBe(formatted);
    expect(run(formatted, format)).toBe(plain);
  });
  it("keeps the line mark of one whole line outside", () => {
    expect(run("«- item»", "bold")).toBe("- **«item»**");
    expect(run("«## Title»", "italic")).toBe("## *«Title»*");
    expect(run("«- **item**»", "bold")).toBe("- «item»");
  });
  it("marks only what is selected on the first and last line", () => {
    expect(run("o«ne\ntw»o", "bold")).toBe("o**«ne**\n**tw»**o");
    expect(run("o**«ne**\n**tw»**o", "bold")).toBe("o«ne\ntw»o");
  });
  it("adds to the lines without it before removing from any", () => {
    expect(run("«**a**\nb»", "bold")).toBe("**«a**\n**b»**");
    expect(run("«a\n**b**»", "bold")).toBe("**«a**\n**b»**");
  });
});
