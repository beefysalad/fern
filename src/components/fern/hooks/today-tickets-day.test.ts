/* eslint-disable @typescript-eslint/no-explicit-any -- The page is a stand-in, as there is no DOM library here. */
import { afterEach, expect, it, vi } from "vitest";
import "../app/projects/fake-dom";

const shared = vi.hoisted(() => ({ appliedToday: "", toast: vi.fn(), session: { data: { user: { id: "u1" } } } }));
vi.mock("@/app/actions/tickets", () => ({ fetchTodayTickets: vi.fn(), finishTicket: vi.fn(), undoFinishTicket: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => shared.session } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: shared.toast, appliedToday: shared.appliedToday }) }));

import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fetchTodayTickets } from "@/app/actions/tickets";
import { useTodayTickets } from "./today-tickets";

const root = createRoot(document.createElement("div") as any);
afterEach(() => root.unmount());

it("reads Today's tickets again when the day turns over while the page stays open, and only then", async () => {
  const due: any = { id: "t1", key: "FERN", number: 1, title: "Due tomorrow", showOnToday: false };
  const read = vi.mocked(fetchTodayTickets).mockResolvedValue({ ok: true, tickets: [] });
  const client = new QueryClient();
  let shown: string[] = [];
  function Page() {
    shown = useTodayTickets().tickets.map((t) => t.title);
    return null;
  }
  const draw = async (day: string) => {
    shared.appliedToday = day;
    root.render(createElement(QueryClientProvider, { client } as { client: QueryClient; children: ReactNode }, createElement(Page)));
    await new Promise((resolve) => setTimeout(resolve, 30));
  };
  // The day is not known until the first snapshot is in.
  await draw("");
  await draw("2026-12-24");
  await draw("2026-12-24");
  expect(read).toHaveBeenCalledTimes(1);
  read.mockResolvedValue({ ok: true, tickets: [due] });
  await draw("2026-12-25");
  expect(read).toHaveBeenCalledTimes(2);
  expect(shown).toEqual(["Due tomorrow"]);
});
