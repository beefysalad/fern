import { describe, expect, it } from "vitest";
import { decl, loadFernCss, ruleCount } from "@/test/css";

const css = loadFernCss();

describe("Flow controls", () => {
  it("centres the main control with no inner gap", () => {
    expect(decl(css, ".fl-main", "gap")).toBe("0");
  });
  it("pads the label only when shown", () => {
    expect(decl(css, '.fl-lbl[data-on="true"]', "margin-left")).toBe("10px");
    expect(decl(css, ".fl-lbl", "margin-left")).toBe("0");
  });
  it("has a single .fl-ctrls rule", () => expect(ruleCount(css, ".fl-ctrls")).toBe(1));
  it("has no dead rules", () => {
    expect(ruleCount(css, ".fl-go svg")).toBe(0);
    expect(ruleCount(css, ".fl-discard")).toBe(0);
    expect(ruleCount(css, ".fl-next")).toBe(0);
    expect(ruleCount(css, ".fl-grid>.mn-card:last-child")).toBe(0);
  });
  it("centres the Start next row", () => {
    expect(decl(css, ".fl-next-row", "justify-content")).toBe("center");
  });
});
