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
    const formatted = `- «${m}one${m}\n\n1. [ ] ${m}two${m}\n> ${m}three${m}»`;
    expect(run("«- one\n\n1. [ ] two\n> three»", format)).toBe(formatted);
    expect(run(formatted, format)).toBe(plain);
  });
  it("keeps the line mark of one whole line outside", () => {
    expect(run("«- item»", "bold")).toBe("- **«item»**");
    expect(run("«## Title»", "italic")).toBe("## *«Title»*");
    expect(run("«- **item**»", "bold")).toBe("- «item»");
  });
  it("marks only what is selected on the first and last line, then selects the marks too", () => {
    expect(run("o«ne\ntw»o", "bold")).toBe("o«**ne**\n**tw**»o");
    expect(run("o«**ne**\n**tw**»o", "bold")).toBe("o«ne\ntw»o");
  });
  it("adds to the lines without it before removing from any", () => {
    expect(run("«**a**\nb»", "bold")).toBe("«**a**\n**b**»");
    expect(run("«a\n**b**»", "bold")).toBe("«**a**\n**b**»");
  });
  it.each(["«a\n`b` c»", "«c `b`\nd»", "«`b`x\ny»"])("code on %j twice gives the text back", (marked) => {
    const text = marked.replace(/[«»]/g, "");
    const once = applyFormat(text, marked.indexOf("«"), marked.indexOf("»") - 1, "code");
    expect(applyFormat(once.text, once.from, once.to, "code").text).toBe(text);
  });
});

describe("applyFormat: what it leaves alone", () => {
  it("does not reach for marks outside the selection", () => {
    expect(run("`a`«b\nc»", "bold")).toBe("`a`«**b**\n**c**»");
    expect(run("«x\nb»`c`", "bold")).toBe("«**x**\n**b**»`c`");
  });
  it("adds no code fence against another backtick, which would merge the two", () => {
    expect(run("`a`«b»", "code")).toBe("`a`«b»");
    expect(run("`a`«»", "code")).toBe("`a`«»");
    expect(run("`a`«b\nc»", "code")).toBe("`a`«b\n`c`»");
    expect(run("`a`«b\n`c`»", "code")).toBe("`a`«b\nc»");
  });
  it("does not wrap a selection that holds half of a bold or italic pair", () => {
    expect(run("o**«ne**\n**tw»**o", "bold")).toBe("o**«ne**\n**tw»**o");
    expect(run("*«a* b»", "italic")).toBe("*«a* b»");
  });
  it.each(["bold", "italic", "code"] as const)("%s leaves fenced blocks as they are", (format) => {
    for (const marked of ["«```\nx\n```»", "«~~~~ts\nx\n~~~\ny\n~~~~»", "> ```\n> «x»\n> ```", "```\n«»\n```", "```\n«open»"]) {
      expect(run(marked, format)).toBe(marked);
    }
  });
  it("formats the lines around a fenced block", () => {
    expect(run("«a\n```\nx\n```\nb»", "bold")).toBe("«**a**\n```\nx\n```\n**b**»");
  });
  it("counts a list mark followed by a tab", () => {
    expect(run("«-\tone»", "bold")).toBe("-\t**«one»**");
    expect(run("-\ta«»", "list")).toBe("a«»");
    expect(run("1.\t[ ]\ta«»", "step")).toBe("a«»");
  });
});

describe("applyFormat: any selection", () => {
  // A small seeded generator, so a failure can be run again.
  let seed = 7;
  const below = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const alphabet = ["a", "b", "c", " ", " ", "*", "`", "\n"];
  const cases = Array.from({ length: 20000 }, () => {
    const text = Array.from({ length: below(16) }, () => alphabet[below(alphabet.length)]).join("");
    const [from, to] = [below(text.length + 1), below(text.length + 1)].sort((x, y) => x - y);
    return { text, from, to };
  });
  const letters = (text: string) => text.replace(/[^a-z]/g, "");

  it.each(["bold", "italic", "code", "heading", "list", "step"] as const)("%s keeps every letter and a selection inside the text", (format) => {
    const bad = cases.filter(({ text, from, to }) => {
      let out = { text, from, to };
      for (let press = 0; press < 3; press++) {
        out = applyFormat(out.text, out.from, out.to, format);
        // The box of a step holds an x, but none is generated here.
        if (letters(out.text) !== letters(text) || !(out.from >= 0 && out.from <= out.to && out.to <= out.text.length)) return true;
      }
      return false;
    });
    expect(bad.slice(0, 3)).toEqual([]);
  });

  it.each([["bold", "*"], ["italic", "*"], ["code", "`"]] as const)("%s twice gives the text back, away from its own marks", (format, mark) => {
    const clear = cases.filter(({ text, from, to }) => !text.slice(Math.max(0, from - 1), to + 1).includes(mark));
    expect(clear.length).toBeGreaterThan(1000);
    const bad = clear.filter(({ text, from, to }) => {
      const once = applyFormat(text, from, to, format);
      return applyFormat(once.text, once.from, once.to, format).text !== text;
    });
    expect(bad.slice(0, 3)).toEqual([]);
  });
});
