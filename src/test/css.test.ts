import { describe, expect, it } from "vitest";
import { decl, ruleCount, selectorsUsing } from "./css";

describe("css helper", () => {
  it("last rule wins", () => expect(decl("a{x:1}a{x:2}", "a", "x")).toBe("2"));
  it("reads selector lists", () => expect(decl(".p,.q{gap:0}", ".q", "gap")).toBe("0"));
  it("respects at-rule context", () => {
    const css = "@media (max-width:640px){.a{x:1}}";
    expect(decl(css, ".a", "x")).toBeUndefined();
    expect(decl(css, ".a", "x", "@media (max-width:640px)")).toBe("1");
  });
  it("strips comments", () => expect(decl("/* .a{x:9} */.a{x:1}", ".a", "x")).toBe("1"));
  it("counts rules", () => expect(ruleCount(".a{x:1}.b{}.a{y:2}", ".a")).toBe(2));
  it("finds selectors by whole class token", () => {
    expect(selectorsUsing(".x .rv-c{}.ab-rv-c{}@media(a){.rv-c:hover{}}", "rv-c")).toEqual([".x .rv-c", ".rv-c:hover"]);
  });
});
