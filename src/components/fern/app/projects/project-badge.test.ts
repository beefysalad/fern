/* eslint-disable @typescript-eslint/no-explicit-any -- The elements are stand-ins, see fake-dom. */
import { drawn } from "./fake-dom";
import { createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { describe, expect, it } from "vitest";
import { NavMark, ProjectBadge } from "./project-badge";

function show(first: ReactElement) {
  const box: any = document.createElement("div");
  const root = createRoot(box);
  const draw = (element: ReactElement) => flushSync(() => root.render(element));
  draw(first);
  return {
    draw,
    picture: () => drawn(box).find(({ tag }) => tag === "IMG")?.props,
    outer: () => drawn(box)[0].props,
    fail: () => flushSync(() => drawn(box).find(({ tag }) => tag === "IMG")!.props.onError()),
  };
}
const fern = { id: "p1", name: " fern", color: "#7a2fc2", logo: null as string | null };

describe.each([
  ["the badge", ProjectBadge, (outer: any) => outer.children === "F"],
  ["the mark in the menus", NavMark, (outer: any) => outer.className === "dot"],
])("%s", (_name, Mark, isPlain) => {
  it("is the logo when there is one, and plain when there is none", () => {
    const page = show(createElement(Mark, { project: fern }));
    expect(page.picture()).toBeUndefined();
    expect(isPlain(page.outer())).toBe(true);
    page.draw(createElement(Mark, { project: { ...fern, logo: "a.png" } }));
    expect(page.picture()).toMatchObject({ src: "/api/projects/p1/logo/a.png", alt: "" });
  });
  it("is plain when the logo cannot load, and tries a newer one", () => {
    const page = show(createElement(Mark, { project: { ...fern, logo: "a.png" } }));
    page.fail();
    expect(page.picture()).toBeUndefined();
    expect(isPlain(page.outer())).toBe(true);
    page.draw(createElement(Mark, { project: { ...fern, logo: "b.png" } }));
    expect(page.picture().src).toBe("/api/projects/p1/logo/b.png");
  });
});

it("shows a picture that was just picked instead of the saved one, also before there is a project", () => {
  const page = show(createElement(ProjectBadge, { project: { ...fern, logo: "a.png" }, preview: "blob:x" }));
  expect(page.picture().src).toBe("blob:x");
  page.draw(createElement(ProjectBadge, { project: { name: "New", color: "#7a2fc2", logo: null }, preview: "blob:y" }));
  expect(page.picture().src).toBe("blob:y");
});
