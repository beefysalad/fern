import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { TreeRow } from "@/lib/fern/page-tree";

const m = vi.hoisted(() => ({
  client: undefined as unknown,
  pending: [] as Promise<unknown>[],
  setPagePinned: vi.fn(),
  removePage: vi.fn(),
}));
vi.mock("@tanstack/react-query", async (orig) => {
  const real = await orig<typeof import("@tanstack/react-query")>();
  return {
    ...real,
    useQueryClient: () => m.client,
    useQuery: () => ({ data: undefined }),
    useMutation: (o: { mutationFn: (v: unknown) => Promise<unknown>; onSuccess?: (r: unknown, v: unknown) => unknown; onError?: (e: unknown) => unknown }) => ({
      mutate: (v: unknown) => {
        m.pending.push(o.mutationFn(v).then((r) => o.onSuccess?.(r, v), (e) => { o.onError?.(e); }));
      },
      mutateAsync: (v: unknown) => o.mutationFn(v),
    }),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { id: "u" } } }) } }));
vi.mock("@/app/actions/pages", () => ({
  addPage: vi.fn(), bringBackPage: vi.fn(), eraseTrashedPage: vi.fn(), fetchPage: vi.fn(), fetchPageTree: vi.fn(), fetchTrash: vi.fn(),
  relocatePage: vi.fn(), removePage: m.removePage, setPagePinned: m.setPagePinned, sortPages: vi.fn(),
}));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn() }) }));

import { qk } from "@/components/query-keys";
import { usePageActions } from "./pages";

const rows: TreeRow[] = [
  { id: "p1", parentId: null, title: "One", position: 0, pinnedToday: false },
  { id: "p2", parentId: null, title: "Two", position: 1, pinnedToday: false },
];
const deferred = () => { let resolve!: (v?: unknown) => void; const promise = new Promise((a) => { resolve = a; }); return { promise, resolve }; };
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => { vi.clearAllMocks(); m.pending = []; });

describe("usePageActions optimistic paths", () => {
  it("does not refetch the tree while another action's patch on it is still pending", async () => {
    const client = new QueryClient();
    client.setQueryData(qk.pageTree("u"), rows);
    m.client = client;
    const spy = vi.spyOn(client, "invalidateQueries");
    const pin = deferred();
    const trash = deferred();
    m.setPagePinned.mockReturnValue(pin.promise);
    m.removePage.mockReturnValue(trash.promise);
    const a = usePageActions();
    a.pin("p1", true);
    a.trash("p2");
    await tick();
    pin.resolve();
    await tick();
    await tick();
    const treeCalls = () => spy.mock.calls.filter((c) => JSON.stringify(c[0]?.queryKey) === JSON.stringify(qk.pageTree("u")));
    expect(treeCalls()).toHaveLength(0);
    trash.resolve();
    await Promise.all(m.pending);
    expect(treeCalls()).toHaveLength(1);
  });
});
