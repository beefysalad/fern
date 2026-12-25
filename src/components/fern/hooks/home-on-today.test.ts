import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ save: vi.fn(), toast: vi.fn(), user: "u", cache: { homeOnToday: true, hiddenPages: [] as string[] }, saved: true }));
vi.mock("@/app/actions/preferences", () => ({ saveHomeOnTodayAction: m.save }));
vi.mock("@/components/query-keys", () => ({ qk: { preferences: () => ["p"] } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: m.toast }) }));
vi.mock("./account", () => ({ useAccountDay: () => ({ userId: m.user, preferences: { data: m.cache } }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({
  cancelQueries: async () => {},
  getQueryData: () => m.cache,
  setQueryData: (_: unknown, f: (p: typeof m.cache) => typeof m.cache) => { m.cache = f(m.cache); },
}) }));
import { useHomeOnToday } from "./home-on-today";

const server = async (on: boolean) => { m.saved = on; }, fails = async () => { throw new Error("offline"); };
beforeEach(() => { vi.resetAllMocks(); m.user = "u"; m.saved = true; m.cache = { homeOnToday: true, hiddenPages: [] }; });

it.each([["both arrive", server, server], ["Undo fails", server, fails], ["Hide fails", fails, server], ["both fail", fails, fails]])("shows what is really saved when %s", async (_, hide, undo) => {
  m.save.mockImplementationOnce(hide).mockImplementationOnce(undo);
  const { set } = useHomeOnToday();
  await Promise.all([set(false), set(true)]);
  expect(m.cache.homeOnToday).toBe(m.saved);
});
it("sends a quick Undo only after the Hide has arrived, and both for the person who chose", async () => {
  let arrive = () => {};
  m.save.mockImplementationOnce(() => new Promise<void>((r) => { arrive = r; })).mockImplementationOnce(server);
  const { set } = useHomeOnToday();
  const both = [set(false), set(true)];
  await vi.waitFor(() => expect(m.save).toHaveBeenCalledTimes(1));
  m.user = "someone else";
  arrive();
  await Promise.all(both);
  expect(m.save.mock.calls).toEqual([[false, "u"], [true, "u"]]);
});
it("stays hidden when Undo is pressed later and fails", async () => {
  m.save.mockImplementationOnce(server).mockImplementationOnce(fails);
  const { set } = useHomeOnToday();
  await set(false);
  await set(true);
  expect([m.cache.homeOnToday, m.saved]).toEqual([false, false]);
});
