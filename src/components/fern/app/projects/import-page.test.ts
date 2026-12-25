/* eslint-disable @typescript-eslint/no-explicit-any -- A stand-in for the page, as there is no DOM library here. */
import { beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./fake-dom";

const shared = vi.hoisted(() => ({ projects: { projects: [] as any[], loading: false, error: false, retry: vi.fn() } }));
vi.mock("@/app/actions/github", () => ({ bringIssues: vi.fn(), endGithub: vi.fn(), fetchGithubStatus: vi.fn(), fetchIssues: vi.fn(), fetchRepos: vi.fn(), startGithub: vi.fn(), takeBackIssues: vi.fn() }));
vi.mock("@/app/actions/tickets", () => ({ fetchTickets: vi.fn(async () => ({ ok: true, tickets: [] })) }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { id: "u1" } } }) } }));
vi.mock("@/components/fern/store", () => { const context = { toast: vi.fn() }; return { useFern: () => context }; });
vi.mock("@/components/fern/hooks/projects", () => ({ useProjects: () => shared.projects }));
vi.mock("next/link", () => ({ default: () => null }));
// This loads server code.
vi.mock("../shared", () => ({ PageHeader: () => null }));
vi.mock("../github-connection", async () => { const { createElement: draw } = await import("react"); return { GithubConnection: ({ github }: any) => draw("i", { className: "conn", title: github.status.state }) }; });
vi.mock("./pick-list", async () => { const { createElement: draw } = await import("react"); return { PickList: (props: object) => draw("b", { ...props, className: "pick" }) }; });
vi.mock("./issue-picker", async () => { const { createElement: draw } = await import("react"); return { IssuePicker: (props: object) => draw("b", { ...props, className: "issues" }) }; });

import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as actions from "@/app/actions/github";
import { ImportPage } from "./import-page";

const server = vi.mocked(actions) as any;
const app = { id: "p1", key: "APP", name: "App", color: "#2383e2", repoUrl: "https://github.com/me/app", parked: false };
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
let box: any;
let draw: () => Promise<void>;
const find = (is: (props: any) => boolean): any => drawn(box).findLast(({ props }) => is(props))?.props;
const list = (label: string) => find((p) => p.label === label);
const said = () => drawn(box).map(({ props }) => props.children).flat().filter((c) => typeof c === "string").join(" ");
const press = async () => { find((p) => p.className === "issues").onImport({ issues: [], comments: true, keepPrefix: false }); await settle(); };

beforeEach(async () => {
  vi.clearAllMocks();
  Object.assign(globalThis, { location: { href: "https://fern.test/projects/import" } });
  Object.assign(shared.projects, { projects: [app], loading: false, error: false });
  server.fetchGithubStatus.mockResolvedValue({ ok: true, status: { state: "connected", login: "ana" } });
  server.fetchRepos.mockResolvedValue({ ok: true, repos: [{ name: "me/app", private: true, archived: false }, { name: "me/other", private: true, archived: false }] });
  server.fetchIssues.mockResolvedValue({ ok: true, issues: [{ number: 1 }], more: false });
  server.bringIssues.mockResolvedValue({ ok: false, rejected: "invalid", message: "Connect GitHub again" });
  box = document.createElement("div");
  const root = createRoot(box);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  draw = async () => { root.render(createElement(QueryClientProvider, { client } as { client: QueryClient; children: ReactNode }, createElement(ImportPage, { wanted: "APP" }))); await settle(); };
});

it("offers to try again when the projects cannot be read, and no new project", async () => {
  Object.assign(shared.projects, { projects: [], error: true });
  await draw();
  expect(said()).toContain("Could not load your projects");
  expect(list("Project")).toBeUndefined();
  find((p) => p.children === "Try again").onClick();
  expect(shared.projects.retry).toHaveBeenCalled();
});

it("asks for a project again when the one it was opened from is gone, and makes no new one", async () => {
  await draw();
  expect(list("Project").value).toEqual(["p1"]);
  list("Repository").onChange(["me/app"]);
  await settle();
  shared.projects.projects = [];
  await draw();
  await press();
  expect(server.bringIssues).not.toHaveBeenCalled();
  expect(said()).toContain("Pick a project first");
  list("Project").onChange(["new"]);
  await settle();
  await press();
  expect(server.bringIssues).toHaveBeenCalledWith(expect.objectContaining({ into: { create: expect.anything() } }));
});

it("asks again when a project that was picked is gone", async () => {
  shared.projects.projects = [app, { ...app, id: "p2", key: "TWO", repoUrl: null }];
  await draw();
  list("Project").onChange(["p2"]);
  shared.projects.projects = [app];
  await settle();
  await draw();
  await press();
  expect(server.bringIssues).not.toHaveBeenCalled();
  expect(said()).toContain("Pick a project first");
});

it("reads the connection again after an import that failed", async () => {
  await draw();
  const before = server.fetchGithubStatus.mock.calls.length;
  server.fetchGithubStatus.mockResolvedValue({ ok: true, status: { state: "expired", login: "ana" } });
  await press();
  expect(server.fetchGithubStatus.mock.calls.length).toBeGreaterThan(before);
});

it("does not take a new project with the same short code for the one it was opened from", async () => {
  await draw();
  list("Repository").onChange(["me/app"]);
  await settle();
  shared.projects.projects = [{ ...app, id: "p9" }];
  await draw();
  await press();
  expect(server.bringIssues).not.toHaveBeenCalled();
  expect(said()).toContain("Pick a project first");
});
