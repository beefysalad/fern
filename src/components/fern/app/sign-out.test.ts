/* eslint-disable @typescript-eslint/no-explicit-any -- A stand-in for the page, as there is no DOM library here. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const shared = vi.hoisted(() => ({ toast: vi.fn(), signOutAndClear: vi.fn(async () => {}) }));
vi.mock("@/components/query-keys", async (original) => ({ ...(await original<object>()), signOutAndClear: shared.signOutAndClear }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("@/components/fern/store", () => { const context = { toast: shared.toast }; return { useFern: () => context }; });

import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NewTicketForm } from "@/lib/fern/new-ticket";
import { useSignOut } from "./nav-data";

const box: any = document.createElement("div");
const root = createRoot(box);
const assign = vi.fn();
function Button() {
  const { signOut } = useSignOut();
  return createElement("button", { onClick: signOut });
}
const press = async () => {
  drawn(box).find(({ tag }) => tag === "BUTTON")!.props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 20));
};
beforeEach(() => {
  vi.stubGlobal("location", { assign });
  flushSync(() => root.render(createElement(QueryClientProvider, { client: new QueryClient() } as { client: QueryClient; children: ReactNode }, createElement(Button))));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("asks first about a new ticket that the browser does not hold, and again when it was typed on since", async () => {
  vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("full"); });
  const form = new NewTicketForm({ store: localStorage, userId: "u1", project: { key: "FERN", id: "p1" }, projects: [{ key: "FERN", id: "p1" }] });
  form.open({ key: "FERN", id: "p1" }, [{ key: "FERN", id: "p1" }]);
  form.update({ title: "Undo" });
  await press();
  expect(shared.toast).toHaveBeenLastCalledWith(expect.stringMatching(/^"Undo" has changes that could not be saved, and signing out deletes them/));
  form.update({ description: "More" });
  await press();
  expect(shared.toast).toHaveBeenCalledTimes(2);
  expect(shared.signOutAndClear).not.toHaveBeenCalled();
  await press();
  expect(shared.signOutAndClear).toHaveBeenCalledTimes(1);
  expect(assign).toHaveBeenCalledTimes(1);
  form.discard();
});
