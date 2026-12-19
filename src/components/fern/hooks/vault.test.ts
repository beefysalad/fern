import { describe, expect, it, vi } from "vitest";
import type { VaultItemView } from "@/lib/fern/vault";

vi.mock("@/app/actions/vault", () => ({ fetchVault: vi.fn(), markVaultDone: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn() }) }));

import { qk } from "@/components/query-keys";
import { insertItem, patchItem, dropItem } from "./vault";

const item = (id: string, createdAt: string, extra: Partial<VaultItemView> = {}): VaultItemView => ({
  id, kind: "MOVIE", title: `Item ${id}`, url: null, sourceHost: null, tmdbId: null, year: null,
  lengthMins: null, posterPath: null, imageUrl: null, note: null, favorite: false, startedAt: null, season: null, episode: null, watchLinks: [], doneAt: null, createdAt, ...extra,
});

const a = item("a", "2026-12-08T10:00:00.000Z");
const b = item("b", "2026-12-07T10:00:00.000Z");
const c = item("c", "2026-12-06T10:00:00.000Z");

describe("qk.vault", () => {
  it("starts with its domain then the user id, and never collides across users", () => {
    expect(qk.vault("u1").slice(0, 2)).toEqual(["vault", "u1"]);
    expect(qk.vault("A")).not.toEqual(qk.vault("B"));
  });
});

describe("vault cache helpers", () => {
  it("replace updates one item without touching the others", () => {
    const list = [a, b, c];
    const next = patchItem(list, "b", { doneAt: "2026-12-08T12:00:00.000Z", title: "Renamed" });
    expect(next[1]).toEqual({ ...b, doneAt: "2026-12-08T12:00:00.000Z", title: "Renamed" });
    expect(next[0]).toBe(a);
    expect(next[2]).toBe(c);
    expect(list[1]).toBe(b);
  });

  it("replace with an unknown id changes nothing", () => {
    expect(patchItem([a, b], "zz", { title: "x" })).toEqual([a, b]);
  });

  it("remove then add restores the order by createdAt descending", () => {
    const removed = dropItem([a, b, c], "b");
    expect(removed.map((i) => i.id)).toEqual(["a", "c"]);
    expect(insertItem(removed, b).map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("add puts a new item first and never duplicates an id", () => {
    const fresh = item("d", "2026-12-09T10:00:00.000Z");
    expect(insertItem([a, b], fresh).map((i) => i.id)).toEqual(["d", "a", "b"]);
    expect(insertItem([a, b], { ...a, title: "Again" }).map((i) => i.title)).toEqual(["Again", "Item b"]);
  });

  it("ties on createdAt fall back to id descending, like the server", () => {
    const x = item("x", "2026-12-08T10:00:00.000Z");
    expect(insertItem([x], a).map((i) => i.id)).toEqual(["x", "a"]);
  });
});
