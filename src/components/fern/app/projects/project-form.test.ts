/* eslint-disable @typescript-eslint/no-explicit-any -- A stand-in for the page, as there is no DOM library here. */
import { beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./fake-dom";

const shared = vi.hoisted(() => ({ calls: [] as string[], push: vi.fn(), toast: vi.fn(), shrink: vi.fn(), hook: {} as any }));
vi.mock("next/navigation", () => { const router = { push: shared.push, replace: vi.fn() }; return { useRouter: () => router }; });
vi.mock("next/link", async () => { const { createElement: draw } = await import("react"); return { default: (props: object) => draw("a", props) }; });
vi.mock("@/components/fern/store", () => { const context = { toast: shared.toast }; return { useFern: () => context }; });
vi.mock("@/components/fern/hooks/projects", () => ({ useProjects: () => shared.hook }));
vi.mock("@/lib/fern/shrink-image", () => ({ shrinkImage: shared.shrink }));

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { ProjectForm } from "./project-form";

const fern: any = { id: "p1", key: "FERN", name: "Fern", color: "#7a2fc2", description: null, repoUrl: null, parked: false, logo: null };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
let box: any;
const all = () => drawn(box);
const words = (children: any): string => [children].flat(9).filter((c) => typeof c === "string").join("");
const button = (name: string) => all().find(({ tag, props }) => tag === "BUTTON" && words(props.children) === name)?.props;
const picture = () => all().find(({ tag }) => tag === "IMG")?.props.src;
const said = () => all().map(({ props }) => words(props.children)).join("|");
const open = async (props: Parameters<typeof ProjectForm>[0]) => { createRoot(box).render(createElement(ProjectForm, props)); await settle(); };
const pick = async (file: object = { type: "image/png", size: 10 }) => { all().find(({ props }) => props.type === "file")!.props.onChange({ target: { files: [file], value: "x" } }); await settle(); };
const save = async () => { all().find(({ tag }) => tag === "FORM")!.props.onSubmit({ preventDefault() {} }); await settle(); };

beforeEach(() => {
  vi.clearAllMocks();
  shared.calls = [];
  shared.shrink.mockReset().mockResolvedValue({ blob: "small", url: "data:new" });
  const done = (name: string, project: any = fern) => vi.fn(async () => { shared.calls.push(name); return { ok: true, project }; });
  shared.hook = { projects: [], create: done("create"), edit: done("edit"), remove: vi.fn(), setLogo: done("setLogo"), clearLogo: done("clearLogo") };
  box = document.createElement("div");
});

it("has no logo field without image storage", async () => {
  await open({ project: fern, logos: false });
  expect(button("Upload logo")).toBeUndefined();
  await save();
  expect(shared.calls).toEqual(["edit"]);
});

it("shows a picked logo at once and saves it after the other fields", async () => {
  await open({ project: fern, logos: true });
  expect(button("Remove")).toBeUndefined();
  await pick();
  expect(picture()).toBe("data:new");
  expect(shared.calls).toEqual([]);
  expect(button("Replace")).toBeDefined();
  await save();
  expect(shared.calls).toEqual(["edit", "setLogo"]);
  expect(shared.hook.setLogo).toHaveBeenCalledWith(fern, "small");
  expect(shared.push).toHaveBeenCalledWith("/projects/FERN");
});

it("removes a saved logo only when the form is saved", async () => {
  await open({ project: { ...fern, logo: "a.png" }, logos: true });
  expect(picture()).toBe("/api/projects/p1/logo/a.png");
  button("Remove").onClick();
  await settle();
  expect(picture()).toBeUndefined();
  expect(button("Upload logo")).toBeDefined();
  await save();
  expect(shared.calls).toEqual(["edit", "clearLogo"]);
});

it("leaves a logo nobody touched alone", async () => {
  await open({ project: { ...fern, logo: "a.png" }, logos: true });
  await save();
  expect(shared.calls).toEqual(["edit"]);
});

it("sends nothing for a logo that was picked and taken away again", async () => {
  await open({ project: fern, logos: true });
  await pick();
  button("Remove").onClick();
  await settle();
  await save();
  expect(shared.calls).toEqual(["edit"]);
});

it("says what is wrong with a file and keeps the logo there was", async () => {
  await open({ project: { ...fern, logo: "a.png" }, logos: true });
  await pick({ type: "text/plain", size: 10 });
  expect(said()).toContain("Choose a PNG, JPG or WebP image.");
  await pick({ type: "image/png", size: 11 * 1024 * 1024 });
  expect(said()).toContain("That image is over 10 MB. Choose a smaller one.");
  shared.shrink.mockRejectedValueOnce(new Error("broken"));
  await pick();
  expect(said()).toContain("That image could not be read. Try another one.");
  expect(picture()).toBe("/api/projects/p1/logo/a.png");
});

it("cannot be saved while a picture is being made small", async () => {
  let finish!: (made: object) => void;
  shared.shrink.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  await open({ project: fern, logos: true });
  await pick();
  expect(button("Save").disabled).toBe(true);
  // Not disabled, which would take the keyboard's place on the page away.
  expect(button("Upload logo")).toMatchObject({ disabled: false, "aria-disabled": true });
  finish({ blob: "small", url: "data:new" });
  await settle();
  expect(button("Save").disabled).toBe(false);
});

it.each(["works", "fails"])("forgets a picture that was still being made small when Cancel was pressed, also when it %s", async (how) => {
  let settleIt!: () => void;
  shared.shrink.mockReturnValueOnce(new Promise((resolve, reject) => { settleIt = () => (how === "works" ? resolve({ blob: "small", url: "data:new" }) : reject(new Error("broken"))); }));
  await open({ logos: true });
  await pick();
  all().find(({ tag, props }) => tag === "A" && props.children === "Cancel")!.props.onClick();
  await settle();
  settleIt();
  await settle();
  expect(picture()).toBeUndefined();
  expect(said()).not.toContain("could not be read");
  expect(button("Create project").disabled).toBe(false);
});

it("stays on the form with the picture when an edited project's logo cannot be saved", async () => {
  shared.hook.setLogo = vi.fn(async () => ({ ok: false, message: "Fern could not reach its image storage. Try again in a few minutes." }));
  await open({ project: fern, logos: true });
  await pick();
  await save();
  expect(said()).toContain("Fern could not reach its image storage.");
  expect(picture()).toBe("data:new");
  expect(shared.push).not.toHaveBeenCalled();
  expect(button("Save").disabled).toBe(false);
});

it("goes on to a new project whose logo could not be saved, and says so", async () => {
  shared.hook.setLogo = vi.fn(async () => ({ ok: false, message: "no" }));
  await open({ logos: true });
  all().find(({ props }) => props.placeholder === "Recipe box")!.props.onChange({ target: { value: "Fern" } });
  await pick();
  await save();
  expect(shared.calls).toEqual(["create"]);
  expect(shared.toast).toHaveBeenCalledWith("Project created, but the logo could not be saved. Add it again from Edit project.");
  expect(shared.push).toHaveBeenCalledWith("/projects/FERN");
});
