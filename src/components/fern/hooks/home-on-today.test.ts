import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ save: vi.fn(), toast: vi.fn(), cache: { homeOnToday: true, hiddenPages: [] as string[] }, saved: true }));
vi.mock("@/app/actions/preferences", () => ({ saveHomeOnTodayAction: m.save }));
vi.mock("@/components/query-keys", () => ({ qk: { preferences: () => ["p"] } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: m.toast }) }));
vi.mock("./account", () => ({ useAccountDay: () => ({ userId: "u", preferences: { data: m.cache } }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({
  cancelQueries: async () => {},
  setQueryData: (_: unknown, f: (p: typeof m.cache) => typeof m.cache) => { m.cache = f(m.cache); },
  invalidateQueries: async () => { m.cache = { ...m.cache, homeOnToday: m.saved }; },
}) }));
import { useHomeOnToday } from "./home-on-today";

const server = async (on: boolean) => { m.saved = on; }, fails = async () => { throw new Error("offline"); };
beforeEach(() => { vi.resetAllMocks(); m.saved = true; m.cache = { homeOnToday: true, hiddenPages: [] }; });

it("shows what is really saved when Hide, Undo or both fail", async () => {
  const { set } = useHomeOnToday();
  for (const [hide, undo] of [[server, fails], [fails, server], [fails, fails], [server, server]]) {
    m.saved = true;
    m.cache = { ...m.cache, homeOnToday: true };
    m.save.mockImplementationOnce(hide).mockImplementationOnce(undo);
    await Promise.all([set(false), set(true)]);
    expect(m.cache.homeOnToday).toBe(m.saved);
  }
});
it("sends a quick Undo only after the Hide has arrived", async () => {
  let arrive = () => {};
  m.save.mockImplementationOnce(() => new Promise<void>((r) => { arrive = r; })).mockImplementationOnce(server);
  const { set } = useHomeOnToday();
  const hide = set(false), undo = set(true);
  await vi.waitFor(() => expect(m.save).toHaveBeenCalledTimes(1));
  arrive();
  await Promise.all([hide, undo]);
  expect(m.save.mock.calls).toEqual([[false], [true]]);
});
