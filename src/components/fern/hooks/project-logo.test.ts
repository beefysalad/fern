import { QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/app/actions/projects", () => ({ addProject: vi.fn(), editProject: vi.fn(), fetchProjects: vi.fn(), removeProject: vi.fn(), saveProjectLogo: vi.fn(), removeProjectLogo: vi.fn() }));
vi.mock("@/app/actions/tickets", () => ({}));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));
import * as actions from "@/app/actions/projects";
import { qk } from "@/components/query-keys";
import type { ProjectView } from "@/lib/fern/tickets";
import { createProjectActions } from "./projects";

const server = vi.mocked(actions);
const fern = { id: "p1", key: "FERN", name: "Fern", parked: false, logo: null } as ProjectView;
const setup = () => {
  const client = new QueryClient();
  client.setQueryData(qk.projects("u1"), [fern]);
  return { act: createProjectActions(client, "u1"), logo: () => client.getQueryData<ProjectView[]>(qk.projects("u1"))![0].logo };
};
beforeEach(() => vi.clearAllMocks());

it("sends the picture for exactly this project, and shows the saved one", async () => {
  server.saveProjectLogo.mockResolvedValue({ ok: true, project: { ...fern, logo: "a.png" } });
  const { act, logo } = setup();
  expect((await act.setLogo(fern, new Blob(["png"], { type: "image/png" }))).ok).toBe(true);
  const [project, form] = server.saveProjectLogo.mock.calls[0];
  expect(project).toEqual({ key: "FERN", id: "p1" });
  expect(await (form.get("logo") as File).text()).toBe("png");
  expect(logo()).toBe("a.png");
});

it("removes it", async () => {
  server.removeProjectLogo.mockResolvedValue({ ok: true, project: fern });
  const { act, logo } = setup();
  expect((await act.clearLogo(fern)).ok).toBe(true);
  expect(logo()).toBeNull();
});

it("gives the server's reason, or a plain sentence when there was no answer", async () => {
  const { act } = setup();
  server.saveProjectLogo.mockResolvedValueOnce({ ok: false, rejected: "invalid", message: "That image is too big." });
  expect(await act.setLogo(fern, new Blob())).toEqual({ ok: false, message: "That image is too big." });
  server.saveProjectLogo.mockRejectedValueOnce(new Error("secret detail"));
  expect(await act.setLogo(fern, new Blob())).toEqual({ ok: false, message: "Could not save the logo. Please try again." });
});
