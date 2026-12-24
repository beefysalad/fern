import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownField } from "./markdown-field";

const render = (over: Partial<Parameters<typeof MarkdownField>[0]> = {}) =>
  renderToStaticMarkup(createElement(MarkdownField, { value: "**Hi**", onChange: () => {}, writing: true, onWriting: () => {}, type: "BUG", ...over }));

describe("MarkdownField", () => {
  it("writes plain text with a labelled field and named format buttons", () => {
    const html = render();
    const id = /<label for="([^"]+)">Description<\/label>/.exec(html)![1];
    expect(html).toContain(`<textarea id="${id}"`);
    expect(html).toContain("**Hi**</textarea>");
    for (const name of ["Bold", "Italic", "Code", "Heading", "List", "Step to tick off", "Link"]) expect(html).toContain(`aria-label="${name}"`);
    expect(html).toContain("Use bug template");
  });

  it("has no text field in Preview, and says when there is nothing to read", () => {
    const html = render({ writing: false, value: " \n" });
    expect(html).not.toContain("<textarea");
    expect(html).toContain("No description yet.");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Preview/);
  });
});
