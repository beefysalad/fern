import { expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const NOW = Date.parse("2026-12-25T12:00:00Z");
const s = vi.hoisted(() => ({ read: {} as { helpers?: object[]; isError: boolean } }));
vi.mock("next/link", async () => {
  const { createElement: draw } = await import("react");
  return { default: (props: object) => draw("a", props) };
});
vi.mock("./virtual-home/cards", async () => {
  const { createElement: draw } = await import("react");
  return { Card: ({ title, children }: { title: string; children: unknown }) => draw("section", null, draw("h2", null, title), children as never) };
});
vi.mock("../hooks/helpers", () => ({ useHelpers: () => ({ ...s.read, now: NOW }) }));

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { HelperCard } from "./virtual-home/helper-card";

const words = (value: unknown): string => (Array.isArray(value) ? value.map(words).join("") : typeof value === "string" || typeof value === "number" ? String(value) : value && typeof value === "object" && "props" in value ? words((value as { props: { children?: unknown } }).props.children) : "");
const show = (desk: "left" | "right", read: typeof s.read) => {
  s.read = read;
  const box = document.createElement("div");
  flushSync(() => createRoot(box).render(createElement(HelperCard, { desk, onClose: vi.fn(), onStep: vi.fn() })));
  const page = drawn(box as never);
  return { title: page.filter((n) => n.tag === "H2").map((n) => words(n.props.children)).join(), text: page.filter((n) => n.tag === "P").map((n) => words(n.props.children)).join(" "), links: page.filter((n) => n.tag === "A").map((n) => n.props.href) };
};
const helper = (name: string, kind: string, minutes: number | null) => ({ id: name, name, kind, lastUsedAt: minutes === null ? null : new Date(NOW - minutes * 60_000).toISOString() });

it("says that it is connected and when it last used Fern, with its name as plain text", () => {
  const card = show("left", { helpers: [helper("Claude Code (fern)", "claude", 3)], isError: false });
  expect(card.title).toBe("Claude Code (fern)");
  expect(card.text).toContain("Last used Fern 3 minutes ago.");
  expect(card.text).toContain("It is at its desk");
  expect(show("left", { helpers: [helper("<b>Bot</b>", "other", 60)], isError: false })).toMatchObject({ title: "<b>Bot</b>", text: expect.stringContaining("It sits down when it uses Fern.") });
  expect(show("right", { helpers: [helper("Codex", "codex", null)], isError: false }).text).toContain("It has not used Fern in the last 30 days.");
});
it("names the ones without a desk", () => {
  const all = [helper("Claude", "claude", 1), helper("Codex", "codex", 1), helper("Cursor", "other", 1), helper("Zed", "other", 1)];
  expect(show("right", { helpers: all, isError: false }).text).toContain("without a desk: Cursor, Zed.");
});
it("offers to connect one at an empty desk, but not before it has read them", () => {
  expect(show("right", { helpers: [], isError: false })).toMatchObject({ title: "Free desk", links: ["/settings?tab=connections"] });
  expect(show("right", { isError: false })).toMatchObject({ title: "Desk", links: [] });
  expect(show("right", { isError: true }).text).toContain("Could not read your assistants");
});
