import { describe, expect, it } from "vitest";
import { countSteps, listSteps, mergeTicks, setStepAt, setStepByText } from "./ticket-markdown";

const md = "- [x] one\r\n* [ ] two\n1. [ ] three\n  - [ ] nested\n```\n- [ ] not a step\n```\n";
const changed = (a: string, b: string) => [...a].filter((ch, i) => ch !== b[i]).length + Math.abs(a.length - b.length);

describe("finding steps", () => {
  it("counts steps outside code blocks", () => {
    expect(countSteps(md)).toEqual({ done: 1, total: 4 });
    expect(countSteps("- plain\n\n[ ] not in a list")).toBeNull();
    expect(countSteps("")).toBeNull();
  });
  it("gives the visible text, without nested steps", () => {
    const source = "- [ ] Press **Ctrl** `K`, [then](https://x.test) ~~stop~~\n  - [x] inner\n- [ ] wrapped\n  over two lines";
    expect(listSteps(source).map((s) => [s.text, s.done])).toEqual([["Press Ctrl K, then stop", false], ["inner", true], ["wrapped over two lines", false]]);
  });
});

describe("setStepAt", () => {
  it("changes one character and nothing else", () => {
    expect(setStepAt(md, listSteps(md)[1].line, true)).toBe(md.replace("* [ ] two", "* [x] two"));
    expect(setStepAt(md, listSteps(md)[0].line, false)).toBe(md.replace("- [x] one", "- [ ] one"));
  });
  it.each([
    "> - [ ] quoted", "> - a\n>   - [ ] deep", "- a\r\n  - b\r\n    - [ ] deep\r\n", "-   [ ]   spaced", "10) [ ] ten", "\uFEFF- [ ] marked", "text\r- [ ] old mac",
  ])("works in %j", (source) => {
    const [step] = listSteps(source);
    const ticked = setStepAt(source, step.line, true);
    expect(changed(source, ticked)).toBe(1);
    expect(listSteps(ticked)[0].done).toBe(true);
  });
  it("leaves the text alone when there is nothing to change", () => {
    expect(setStepAt("- [X] a", 1, true)).toBe("- [X] a");
    expect(setStepAt("- [ ] a", 7, true)).toBe("- [ ] a");
  });
});

describe("setStepByText", () => {
  it("ticks the one step that matches", () => {
    expect(setStepByText("- [ ] a\n- [ ] **b** c", " b c ", true)).toBe("- [ ] a\n- [x] **b** c");
  });
  it("refuses no match or several", () => {
    expect(() => setStepByText("- [ ] a", "b", true)).toThrow("No step matches that text");
    expect(() => setStepByText("- [ ] a\n- [ ] a", "a", true)).toThrow("More than one step matches that text");
  });
});

describe("mergeTicks", () => {
  it("applies newer ticks to the text being typed", () => {
    expect(mergeTicks("- [ ] a", "- [x] a", "- [ ] a\nmore")).toBe("- [x] a\nmore");
    expect(mergeTicks("- [x] a\n- [ ] b", "- [ ] a\n- [x] b", "new\n\n- [ ] b\n- [x] a")).toBe("new\n\n- [x] b\n- [ ] a");
    expect(mergeTicks("- [ ] a\r\n- [ ] b", "- [x] a\r\n- [ ] b", "- [ ] a\n- [ ] b\n- [ ] c")).toBe("- [x] a\n- [ ] b\n- [ ] c");
  });
  it("keeps the typed text when nothing was ticked", () => {
    expect(mergeTicks("- [ ] a", "- [ ] a", "something else")).toBe("something else");
  });
  it("gives up on a real conflict", () => {
    expect(mergeTicks("- [ ] a", "- [x] a\nedited", "- [ ] a\nmore")).toBeNull();
    expect(mergeTicks("- [ ] a", "- [x] a", "- [ ] b")).toBeNull();
    expect(mergeTicks("- [ ] a", "- [x] a", "- [ ] ab")).toBeNull();
    expect(mergeTicks("- [ ] a", "- [x] a", "- [ ] a\n- [ ] a")).toBeNull();
    expect(mergeTicks("- [ ] a\n- [x] a", "- [x] a\n- [ ] a", "- [ ] a")).toBeNull();
  });
  it.each([
    ["a section was deleted", "## Mac\n- [ ] test\n## Win\n- [ ] test", "## Mac\n- [ ] test\n## Win\n- [x] test", "## Mac\n- [ ] test"],
    ["links differ only in address", "- [ ] read [doc](a)\n- [ ] read [doc](b)", "- [x] read [doc](a)\n- [ ] read [doc](b)", "- [ ] read [doc](b)"],
    ["a sub-step was deleted", "- [ ] Mac\n  - [ ] test\n- [ ] Win\n  - [ ] test", "- [ ] Mac\n  - [ ] test\n- [ ] Win\n  - [x] test", "- [ ] Mac\n  - [ ] test\n- [ ] Win"],
    ["steps are only images", "- [ ] ![](a.png)\n- [ ] ![](b.png)", "- [x] ![](a.png)\n- [ ] ![](b.png)", "- [ ] ![](b.png)"],
    ["one step starts like another", "- [ ] Deploy\n- [ ] Deploy\n  the docs", "- [x] Deploy\n- [ ] Deploy\n  the docs", "- [ ] Deploy\n  the docs"],
  ])("does not guess between look-alike steps when %s", (_, base, latest, mine) => {
    expect(mergeTicks(base, latest, mine)).toBeNull();
  });
});
