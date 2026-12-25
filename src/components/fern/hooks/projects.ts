"use client";

import { useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { addProject, editProject, fetchProjects, removeProject, removeProjectLogo, saveProjectLogo } from "@/app/actions/projects";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { clearProjectCopies } from "@/lib/fern/ticket-drafts";
import type { ExactProject, ProjectInput, ProjectPatch, ProjectView } from "@/lib/fern/tickets";
import { orMessage, readBetweenWrites, writeInOrder } from "./project-writes";
import { forgetProject, inBrowser } from "./ticket-texts";

const GONE = "That project is no longer there";

export const projectsQuery = (userId: string) => ({
  queryKey: qk.projects(userId),
  queryFn: readBetweenWrites(async () => {
    const result = await fetchProjects();
    if (!result.ok) throw new Error("Could not read the projects");
    return result.projects;
  }),
  enabled: !!userId,
});

/** Works without React; the hook supplies the account and client. Each resolves with the sentence to show when it failed. */
export function createProjectActions(client: QueryClient, userId: string) {
  const update = (change: (projects: ProjectView[]) => ProjectView[]) =>
    // Active ones first, as the server lists them.
    client.setQueryData<ProjectView[]>(qk.projects(userId), (old) => old && change(old).sort((a, b) => Number(a.parked) - Number(b.parked)));

  const create = (input: ProjectInput) => orMessage(writeInOrder(client, userId, async () => {
    const result = await addProject(input);
    if (result.ok) update((projects) => [...projects.filter((p) => p.id !== result.project.id), result.project]);
    return result;
  }), { missing: GONE, failed: "Could not create the project. Please try again." });

  /** Also parks and unparks, with `{ parked }`. */
  const edit = ({ key, id }: ExactProject, patch: ProjectPatch) => orMessage(writeInOrder(client, userId, async () => {
    const result = await editProject({ key, id }, patch);
    if (result.ok) update((projects) => projects.map((p) => (p.id === result.project.id ? result.project : p)));
    return result;
  }), { missing: GONE, failed: "Could not save the project. Please try again." });

  const logo = (send: typeof removeProjectLogo) => ({ key, id }: ExactProject) => orMessage(writeInOrder(client, userId, async () => {
    const result = await send({ key, id });
    if (result.ok) update((projects) => projects.map((p) => (p.id === result.project.id ? result.project : p)));
    return result;
  }), { missing: GONE, failed: "Could not save the logo. Please try again." });
  const clearLogo = logo(removeProjectLogo);
  /** `image` is small already, see shrinkImage. */
  const setLogo = (project: ExactProject, image: Blob) => logo((exact) => {
    const form = new FormData();
    form.set("logo", image);
    return saveProjectLogo(exact, form);
  })(project);

  /** For good, with its tickets. `confirm` is what the person typed, which has to be the project's code. */
  const remove = ({ key, id }: ExactProject, confirm: string) => orMessage(writeInOrder(client, userId, async () => {
    const result = await removeProject({ key, id }, confirm);
    if (result.ok) {
      update((projects) => projects.filter((p) => p.id !== id));
      forgetProject(userId, key);
      inBrowser((store) => clearProjectCopies(store, userId, key));
      // The code can be used again, and a new project must not open with these tickets.
      client.removeQueries({ queryKey: qk.tickets(userId, key) });
      client.removeQueries({ queryKey: qk.ticket(userId, key, 0).slice(0, -1) });
    }
    return result;
  }), { missing: GONE, failed: "Could not delete the project. Please try again." });

  return { create, edit, setLogo, clearLogo, remove };
}

/** Every project, active ones first. */
export function useProjects() {
  const { data } = authClient.useSession();
  const userId = data?.user.id ?? "";
  const client = useQueryClient();
  const query = useQuery(projectsQuery(userId));
  const actions = useMemo(() => createProjectActions(client, userId), [client, userId]);
  return {
    projects: query.data ?? [],
    loading: query.isPending,
    // A failed background read must not hide projects that are already showing.
    error: query.isError && query.data === undefined,
    retry: () => void query.refetch(),
    ...actions,
  };
}
