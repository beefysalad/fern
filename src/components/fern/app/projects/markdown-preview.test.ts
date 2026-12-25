import { describe, expect, it, vi } from "vitest";
import { drawn } from "./fake-dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { countSteps, listSteps, setStepAt } from "@/lib/fern/ticket-markdown";
import { MarkdownPreview } from "./markdown-preview";

type Onticks = (line: number, done: boolean) => void;
type Box = { checked: boolean; disabled: boolean; "aria-label": string; onChange?: (e: unknown) => void };

const html = (source: string, onTick?: Onticks) => renderToStaticMarkup(createElement(MarkdownPreview, { source, onTick }));

/** The rendered checkboxes, in a box that can be drawn again. */
function draw(source: string, onTick?: Onticks) {
  const box = document.createElement("div");
  const root = createRoot(box);
  const render = (next: string, tick?: Onticks) => {
    flushSync(() => root.render(createElement(MarkdownPreview, { source: next, onTick: tick })));
    return drawn(box).filter(({ tag }) => tag === "INPUT");
  };
  return { render, first: render(source, onTick) };
}
const boxes = (source: string, onTick?: Onticks) => draw(source, onTick).first.map(({ props }) => props as Box);

const hrefs = (out: string) => [...out.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

describe("MarkdownPreview: safety", () => {
  it("shows raw HTML as text", () => {
    const out = html('<script>alert(1)</script>\n\nhi <img src=x onerror="alert(1)">');
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("&lt;img src=x onerror=");
    expect(out).not.toMatch(/<script|<img/);
  });

  it.each(["https://x.test/a", "http://x.test/a", "HTTPS://x.test/a", "mailto:me@x.test"])("links %s in a new tab", (url) => {
    const out = html(`[go](${url})`);
    expect(hrefs(out)).toEqual([url]);
    expect(out).toContain('target="_blank" rel="noopener noreferrer"');
  });

  it.each([
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd", "ftp://x.test", "irc://x.test",
    "xmpp:a@b.test", "/settings", "settings", "#top", "?a=1", "//x.test/a", "\\\\x.test\\a", "https:x.test", "&#106;avascript:alert(1)",
  ])("gives %s no href but keeps its text", (url) => {
    const out = html(`[the words](${url})`);
    expect(out).not.toContain("href");
    expect(out).toContain("the words");
  });

  it("keeps the rule for reference links and autolinks", () => {
    expect(hrefs(html("[a][r] <javascript:alert(1)> <ftp://x.test>\n\n[r]: javascript:alert(1)"))).toEqual([]);
    expect(hrefs(html("www.x.test and me@x.test"))).toEqual(["http://www.x.test", "mailto:me@x.test"]);
  });

  it("draws an image as a link to it, never loading it", () => {
    const out = html("![a chart](https://x.test/a.png) ![](https://x.test/b.png)\n\n![ref][r]\n\n[r]: https://x.test/c.png");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("src=");
    expect(out).not.toContain('rel="preload"');
    expect(hrefs(out)).toEqual(["https://x.test/a.png", "https://x.test/b.png", "https://x.test/c.png"]);
    expect(out).toContain(">a chart</a>");
    expect(out).toContain(">https://x.test/b.png</a>");
  });

  it("gives an image with a disallowed address no href but keeps its words", () => {
    const out = html("![a chart](/a.png) ![](data:image/png;base64,AAAA)");
    expect(out).not.toMatch(/<img|href|src=/);
    expect(out).toContain("a chart");
    expect(out).toContain("data:image/png;base64,AAAA");
  });

  it("does not put a link inside a link for a linked image", () => {
    const out = html("[![badge](https://x.test/a.png)](https://y.test)");
    expect(hrefs(out)).toEqual(["https://y.test"]);
    expect(out).toContain(">badge</a>");
  });
});

describe("MarkdownPreview: content", () => {
  it("renders tables", () => {
    expect(html("| a | b |\n| - | - |\n| 1 | 2 |")).toContain("<table>");
  });

  it("wraps everything in tk-md", () => {
    expect(html("hi")).toBe('<div class="tk-md"><p>hi</p></div>');
  });
});

const STEPS = [
  "- [ ] top",
  "- [x] already",
  "  - [ ] nested **bold** step",
  "",
  "1. [ ] numbered",
  "",
  "> - [ ] quoted",
  "> > * [ ] quoted twice",
  "",
  "- [ ] loose",
  "",
  "- [ ] loose again",
  "",
  "  - [ ] under a loose one",
  "",
  "a note[^n]",
  "",
  "[^n]: - [ ] in a footnote",
  "",
  "```",
  "- [ ] only code",
  "```",
  "",
  "- [ ] last",
].join("\n");

describe("MarkdownPreview: steps", () => {
  it.each([["\n", STEPS], ["\r\n", STEPS.replaceAll("\n", "\r\n")]])("ticks the step that was clicked (%j line ends)", (_, source) => {
    const onTick = vi.fn();
    const found = boxes(source, onTick);
    const steps = listSteps(source);
    expect(found).toHaveLength(countSteps(source)!.total);
    expect(steps).toHaveLength(11);
    const lines = found.map((box) => {
      onTick.mockClear();
      box.onChange!({ target: { checked: !box.checked } });
      expect(onTick).toHaveBeenCalledTimes(1);
      const [line, done] = onTick.mock.calls[0];
      const step = steps.find((s) => s.line === line)!;
      expect(box["aria-label"]).toBe(step.text);
      expect(box.checked).toBe(step.done);
      expect(box.disabled).toBe(false);
      expect(done).toBe(!step.done);
      const changed = listSteps(setStepAt(source, line, done)).filter((s, i) => s.done !== steps[i].done);
      expect(changed.map((s) => s.text)).toEqual([box["aria-label"]]);
      return line;
    });
    expect(lines.toSorted((a, b) => a - b)).toEqual(steps.map((s) => s.line));
  });

  it("disables the checkboxes without onTick", () => {
    const found = boxes("- [ ] a\n- [x] b");
    expect(found.map((b) => [b.disabled, b.checked, b["aria-label"]])).toEqual([[true, false, "a"], [true, true, "b"]]);
  });

  it("keeps the same checkboxes when it is drawn again, or a click and the focus would be lost", () => {
    const { render, first } = draw("- [ ] a\n- [ ] b", vi.fn());
    const onTick = vi.fn();
    const again = render("- [ ] a\n- [x] b, reworded", onTick);
    expect(again.map(({ node }, i) => node === first[i].node)).toEqual([true, true]);
    expect(again.map(({ props }) => [props.checked, props["aria-label"]])).toEqual([[false, "a"], [true, "b, reworded"]]);
    again[1].props.onChange({ target: { checked: false } });
    expect(onTick).toHaveBeenCalledWith(2, false);
  });
});

describe("MarkdownPreview: text it cannot draw", () => {
  it.each([
    ["6,000 quote marks", ">".repeat(6000)],
    ["9,999 list marks", "- ".repeat(9999)],
    ["emphasis inside emphasis", `${"*a ".repeat(3000)}${"b* ".repeat(3000)}`],
    ["emphasis just shallow enough to be read", `${"*a ".repeat(900)}${"b* ".repeat(900)}`],
  ])("shows %s as it was typed, without hanging or failing", (_name, text) => {
    const box = document.createElement("div");
    const from = performance.now();
    flushSync(() => createRoot(box).render(createElement(MarkdownPreview, { source: text })));
    expect(drawn(box)[0]?.props.className).toBe("tk-md");
    if (!_name.includes("shallow")) expect(drawn(box).at(-1)).toMatchObject({ tag: "P", props: { className: "tk-plain", children: text } });
    expect(performance.now() - from).toBeLessThan(10_000);
  }, 60_000);
});

describe("MarkdownPreview: ticket codes and issue numbers", () => {
  const refs = { keys: ["WAND"], repoUrl: "https://github.com/a/b", issues: new Map([[185, { key: "WAND", number: 3 }]]) };
  const out = (source: string, over = {}) => renderToStaticMarkup(createElement(MarkdownPreview, { source, refs: { ...refs, ...over } }));

  it("become links, in lists and bold text too", () => {
    expect(hrefs(out("- **#185** and WAND-12\n- #9"))).toEqual(["/projects/WAND/3", "/projects/WAND/12", "https://github.com/a/b/issues/9"]);
  });

  it("stay as they are inside code and links, and without a repository", () => {
    expect(hrefs(out("`#185`\n\n```\nWAND-12\n```\n\n[#185](https://x.test)"))).toEqual(["https://x.test"]);
    expect(out("this is #1 priority", { repoUrl: null })).toContain("<p>this is #1 priority</p>");
  });

  it("cannot be used by someone's own text to link inside Fern", () => {
    expect(out("[go](/settings) <a data-ref=\"/settings\">x</a>")).not.toMatch(/<a /);
  });
});
