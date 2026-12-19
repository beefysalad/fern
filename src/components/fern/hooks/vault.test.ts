import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import type { VaultItemView } from "@/lib/fern/vault";

vi.mock("@/app/actions/vault", () => ({
  fetchVault: vi.fn(), markVaultDone: vi.fn(), editVaultItem: vi.fn(), setVaultWatchLink: vi.fn(),
  removeVaultItem: vi.fn(), saveVaultLink: vi.fn(), saveVaultText: vi.fn(), saveVaultTitle: vi.fn(),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn() }) }));

import { qk } from "@/components/query-keys";
import { createVaultActions, vaultQueryOptions, insertItem, patchItem, dropItem, rollbackFields } from "./vault";
import { editVaultItem, fetchVault, markVaultDone, removeVaultItem, saveVaultLink, saveVaultText, saveVaultTitle, setVaultWatchLink } from "@/app/actions/vault";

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

type EditResult = Awaited<ReturnType<typeof editVaultItem>>;
type SaveLinkResult = Awaited<ReturnType<typeof saveVaultLink>>;
const accepted = (item: VaultItemView): EditResult => ({ ok: true, item });
const invalid = { ok: false, rejected: "invalid" } as const;
const stream = { label: "Stream", url: "https://watch.example/one" };
const backup = { label: "Backup", url: "https://backup.example/" };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

let nextUser = 0;
const cleanups: (() => void)[] = [];
beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  focusManager.setFocused(undefined);
});

function setup(initial: VaultItemView[] = [a, b]) {
  const userId = `u${++nextUser}`;
  const key = qk.vault(userId);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } });
  let server = initial;
  vi.mocked(fetchVault).mockImplementation(async () => server);
  client.setQueryData(key, initial);
  client.mount();
  const observer = new QueryObserver(client, vaultQueryOptions(userId));
  const unsubscribe = observer.subscribe(() => {});
  cleanups.push(() => { unsubscribe(); client.unmount(); client.clear(); });
  const toast = vi.fn();
  const actions = createVaultActions(client, userId, toast);
  const second = createVaultActions(client, userId, toast);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const data = () => client.getQueryData<VaultItemView[]>(key)!;
  const current = (id: string) => data().find((i) => i.id === id);
  return { client, key, actions, second, data, current, toast, invalidate, setServer: (value: VaultItemView[]) => { server = value; } };
}

describe("vault rollback fields", () => {
  it("restores fields with the write's value, including structurally equal links, and preserves newer edits", () => {
    const before = { ...a, watchLinks: [stream, backup] };
    const mine = { title: "First title", favorite: true, watchLinks: [backup] };
    const current = { ...before, ...mine, title: "Later title", watchLinks: [{ url: backup.url, label: backup.label }] };
    expect(rollbackFields(before, mine, current, [])).toEqual({ favorite: false, watchLinks: [stream, backup] });
    expect(rollbackFields(before, mine, current, ["watchLinks"])).toEqual({ favorite: false });
  });
});

describe("Vault serial writes", () => {
  it("applies edits immediately and ignores an older successful response until the final queued write returns", async () => {
    const { actions, second, current, setServer } = setup();
    const first = deferred<EditResult>();
    const later = deferred<EditResult>();
    vi.mocked(editVaultItem).mockReturnValueOnce(first.promise).mockReturnValueOnce(later.promise);
    const p1 = actions.editItem(a.id, { title: "First" });
    const p2 = second.saveItem(a.id, { title: "Second", watchLinks: [stream] });
    await tick();
    expect(current(a.id)).toMatchObject({ title: "Second", watchLinks: [stream] });
    expect(editVaultItem).toHaveBeenCalledTimes(1);
    first.resolve(accepted({ ...a, title: "First" }));
    expect(await p1).toBe(true);
    expect(current(a.id)).toMatchObject({ title: "Second", watchLinks: [stream] });
    expect(editVaultItem).toHaveBeenCalledTimes(2);
    const authoritative = { ...a, title: "Second", watchLinks: [stream], favorite: true };
    setServer([authoritative, b]);
    later.resolve(accepted(authoritative));
    expect(await p2).toEqual(accepted(authoritative));
    expect(current(a.id)).toEqual(authoritative);
  });

  it("rolls back only the failed write's own fields while a second edit is queued", async () => {
    const { actions, current, setServer, toast } = setup();
    const first = deferred<EditResult>();
    const later = deferred<EditResult>();
    vi.mocked(editVaultItem).mockReturnValueOnce(first.promise).mockReturnValueOnce(later.promise);
    const p1 = actions.editItem(a.id, { title: "First", favorite: true, note: "First note" });
    const p2 = actions.editItem(a.id, { title: "Second", favorite: true, watchLinks: [stream] });
    await tick();
    first.resolve(invalid);
    expect(await p1).toBe(false);
    expect(current(a.id)).toMatchObject({ title: "Second", favorite: true, note: null, watchLinks: [stream] });
    expect(toast).toHaveBeenCalled();
    expect(fetchVault).not.toHaveBeenCalled();
    const updated = { ...a, title: "Second", favorite: true, watchLinks: [stream] };
    setServer([updated, b]);
    later.resolve(accepted(updated));
    expect(await p2).toBe(true);
    expect(current(a.id)).toEqual(updated);
  });

  it("reconciles with the server when the last queued request fails", async () => {
    const { actions, current, setServer } = setup();
    const first = deferred<EditResult>();
    const later = deferred<EditResult>();
    vi.mocked(editVaultItem).mockReturnValueOnce(first.promise).mockReturnValueOnce(later.promise);
    const p1 = actions.editItem(a.id, { title: " First " });
    const p2 = actions.editItem(a.id, { favorite: true });
    await tick();
    const confirmed = { ...a, title: "First" };
    setServer([confirmed, b]);
    first.resolve(accepted(confirmed));
    await p1;
    later.reject(new Error("offline"));
    expect(await p2).toBe(false);
    // The refresh runs in the background once the writes settle.
    await vi.waitFor(() => expect(current(a.id)).toEqual(confirmed));
    expect(fetchVault).toHaveBeenCalledTimes(1);
  });

  it("returns to the last confirmed link when two same-item changes both fail and the refresh fails too", async () => {
    const original = { ...a, watchLinks: [{ label: null, url: "https://old.example/" }] };
    const { actions, current } = setup([original, b]);
    vi.mocked(fetchVault).mockRejectedValue(new Error("offline"));
    const first = deferred<EditResult>();
    const second = deferred<EditResult>();
    vi.mocked(setVaultWatchLink).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const p1 = actions.setWatchLink(a.id, "https://failed1.example/");
    const p2 = actions.setWatchLink(a.id, "https://failed2.example/");
    await tick();
    first.resolve(invalid);
    await p1;
    expect(current(a.id)?.watchLinks[0].url).toBe("https://failed2.example/");
    second.resolve(invalid);
    expect(await p2).toBe(false);
    expect(current(a.id)?.watchLinks).toEqual(original.watchLinks);
  });

  it("returns to the earlier accepted link, not the original, when a later change fails and the refresh fails", async () => {
    const original = { ...a, watchLinks: [{ label: null, url: "https://old.example/" }] };
    const { actions, current } = setup([original, b]);
    vi.mocked(fetchVault).mockRejectedValue(new Error("offline"));
    const accepted1 = { ...original, watchLinks: [{ label: null, url: "https://one.example/" }] };
    const first = deferred<EditResult>();
    const second = deferred<EditResult>();
    vi.mocked(setVaultWatchLink).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const p1 = actions.setWatchLink(a.id, "https://one.example/");
    const p2 = actions.setWatchLink(a.id, "https://two.example/");
    await tick();
    first.resolve(accepted(accepted1));
    await p1;
    second.resolve(invalid);
    expect(await p2).toBe(false);
    expect(current(a.id)?.watchLinks).toEqual(accepted1.watchLinks);
  });

  it("shows the whole last confirmed copy when the final write fails, even if it carries changes the failed patch never touched", async () => {
    const original = { ...a, watchLinks: [{ label: null, url: "https://old.example/" }] };
    const { actions, current } = setup([original, b]);
    vi.mocked(fetchVault).mockRejectedValue(new Error("offline"));
    const first = deferred<EditResult>();
    const second = deferred<EditResult>();
    vi.mocked(setVaultWatchLink).mockReturnValueOnce(first.promise);
    vi.mocked(editVaultItem).mockReturnValueOnce(second.promise);
    const p1 = actions.setWatchLink(a.id, "https://new.example/");
    const p2 = actions.editItem(a.id, { favorite: true });
    await tick();
    const authoritative = { ...original, title: "Normalized", watchLinks: [{ label: null, url: "https://new.example/" }, { label: "Backup", url: "https://backup.example/" }] };
    first.resolve(accepted(authoritative));
    await p1;
    second.resolve(invalid);
    expect(await p2).toBe(false);
    expect(current(a.id)).toEqual(authoritative);
  });

  it("serializes setDone, default watch links, and edit sheet writes across consumers", async () => {
    const series = { ...a, kind: "SERIES" as const, watchLinks: [stream, backup] };
    const { actions, second, current, setServer } = setup([series, b]);
    const finish = deferred<EditResult>();
    const link = deferred<EditResult>();
    vi.mocked(markVaultDone).mockReturnValueOnce(finish.promise);
    vi.mocked(setVaultWatchLink).mockReturnValueOnce(link.promise);
    const done = actions.setDone(a.id, true);
    const watch = second.setWatchLink(a.id, "https://backup.example");
    const edited = actions.saveItem(a.id, { episode: 4 });
    await tick();
    expect(markVaultDone).toHaveBeenCalledOnce();
    expect(setVaultWatchLink).not.toHaveBeenCalled();
    expect(editVaultItem).not.toHaveBeenCalled();
    expect(current(a.id)).toMatchObject({ watchLinks: [backup], episode: 4 });
    expect(current(a.id)?.doneAt).not.toBeNull();
    const doneItem = { ...series, doneAt: "2026-12-19T00:00:00.000Z" };
    finish.resolve(accepted(doneItem));
    await done;
    expect(setVaultWatchLink).toHaveBeenCalledWith(a.id, "https://backup.example/");
    expect(editVaultItem).not.toHaveBeenCalled();
    const final = { ...doneItem, watchLinks: [backup], episode: 4 };
    setServer([final, b]);
    vi.mocked(editVaultItem).mockResolvedValueOnce(accepted(final));
    link.resolve(accepted({ ...doneItem, watchLinks: [backup] }));
    expect(await watch).toBe(true);
    expect(await edited).toEqual(accepted(final));
    expect(current(a.id)).toEqual(final);
  });

  it("does not send an invalid default link and maps a cleared list optimistically", async () => {
    const { actions, current, setServer } = setup([{ ...a, watchLinks: [stream, backup] }]);
    expect(await actions.setWatchLink(a.id, "https:example.com")).toBe(false);
    expect(setVaultWatchLink).not.toHaveBeenCalled();
    const clear = deferred<EditResult>();
    vi.mocked(setVaultWatchLink).mockReturnValueOnce(clear.promise);
    const pending = actions.setWatchLink(a.id, null);
    await tick();
    expect(current(a.id)?.watchLinks).toEqual([backup]);
    const final = { ...a, watchLinks: [backup] };
    setServer([final]);
    clear.resolve(accepted(final));
    expect(await pending).toBe(true);
    expect(current(a.id)).toEqual(final);
  });

  it("leaves an existing newer edit in the cache when a duplicate add lands while it is pending", async () => {
    const { actions, current, setServer } = setup([{ ...a, watchLinks: [stream] }]);
    const pending = deferred<EditResult>();
    vi.mocked(setVaultWatchLink).mockReturnValueOnce(pending.promise);
    const edit = actions.setWatchLink(a.id, backup.url);
    await tick();
    await actions.track(async () => actions.add({ ...a, watchLinks: [stream] }));
    expect(current(a.id)?.watchLinks).toEqual([{ label: "Stream", url: backup.url }]);
    const final = { ...a, watchLinks: [{ label: "Stream", url: backup.url }] };
    setServer([final]);
    pending.resolve(accepted(final));
    await edit;
    expect(current(a.id)).toEqual(final);
  });
});

describe("Vault pending group", () => {
  it("keeps a newer confirmed edit when an overlapping duplicate add arrives after the item queue drains", async () => {
    const { actions, second, current, setServer } = setup([{ ...a, watchLinks: [stream] }]);
    const duplicate = deferred<VaultItemView>();
    const adding = second.track(async () => {
      second.add(await duplicate.promise);
      expect(current(a.id)?.watchLinks).toEqual([{ label: "Stream", url: backup.url }]);
    });
    const final = { ...a, watchLinks: [{ label: "Stream", url: backup.url }] };
    vi.mocked(setVaultWatchLink).mockResolvedValueOnce(accepted(final));
    setServer([final]);
    expect(await actions.setWatchLink(a.id, backup.url)).toBe(true);
    duplicate.resolve({ ...a, watchLinks: [stream] });
    await adding;
    expect(current(a.id)).toEqual(final);
  });

  it("defers manual retry and direct refetch until the group is idle", async () => {
    const { actions, client, key, current, setServer, invalidate } = setup();
    const write = deferred<EditResult>();
    vi.mocked(editVaultItem).mockReturnValueOnce(write.promise);
    const pending = actions.editItem(a.id, { favorite: true });
    await tick();
    actions.retry();
    expect(invalidate).not.toHaveBeenCalled();
    const direct = client.refetchQueries({ queryKey: key });
    await tick();
    expect(fetchVault).not.toHaveBeenCalled();
    const final = { ...a, favorite: true };
    setServer([final, b]);
    write.resolve(accepted(final));
    await Promise.all([pending, direct]);
    expect(current(a.id)).toEqual(final);
    expect(fetchVault).toHaveBeenCalledTimes(1);
  });

  it("does not refetch after a failure for A until B's edit has reconciled", async () => {
    const { actions, second, current, setServer, invalidate } = setup();
    const failed = deferred<EditResult>();
    const pending = deferred<EditResult>();
    vi.mocked(editVaultItem).mockReturnValueOnce(failed.promise).mockReturnValueOnce(pending.promise);
    const p1 = actions.editItem(a.id, { favorite: true });
    const p2 = second.editItem(b.id, { title: "Updated" });
    await tick();
    failed.resolve(invalid);
    expect(await p1).toBe(false);
    expect(current(a.id)).toEqual(a);
    expect(current(b.id)?.title).toBe("Updated");
    expect(invalidate).not.toHaveBeenCalled();
    const confirmed = { ...b, title: "Updated" };
    setServer([a, confirmed]);
    pending.resolve(accepted(confirmed));
    expect(await p2).toBe(true);
    expect(fetchVault).toHaveBeenCalledTimes(1);
    expect(current(b.id)).toEqual(confirmed);
  });

  it.each(["add", "delete", "restore"] as const)("defers a failure refetch until a pending %s finishes cache reconciliation", async (operation) => {
    const { actions, second, current, setServer, invalidate } = setup();
    const failed = deferred<EditResult>();
    const write = deferred<void>();
    const restored = { ...b, id: c.id, watchLinks: [stream], title: "Restored" };
    vi.mocked(editVaultItem).mockReturnValueOnce(failed.promise);
    const p1 = actions.editItem(a.id, { favorite: true });
    let p2: Promise<unknown>;
    if (operation === "add") {
      p2 = second.track(async () => { await write.promise; second.add(restored); setServer([a, b, restored]); });
    } else if (operation === "delete") {
      vi.mocked(removeVaultItem).mockImplementationOnce(async () => { await write.promise; setServer([a]); return { ok: true }; });
      p2 = second.deleteItem(b);
    } else {
      vi.mocked(saveVaultText).mockImplementationOnce(async () => { await write.promise; setServer([a, b, restored]); return { status: "created", item: restored }; });
      p2 = second.restoreItem({ ...c, watchLinks: [stream] });
    }
    await tick();
    failed.resolve(invalid);
    expect(await p1).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();
    expect(fetchVault).not.toHaveBeenCalled();
    if (operation === "delete") expect(current(b.id)).toBeUndefined();
    write.resolve();
    await p2;
    expect(fetchVault).toHaveBeenCalledTimes(1);
    if (operation === "delete") expect(current(b.id)).toBeUndefined();
    else expect(current(c.id)).toEqual(restored);
  });

  it("keeps the group pending during restore's follow-up edit and done requests", async () => {
    const { actions, second, current, setServer, invalidate } = setup();
    const restored = { ...c, watchLinks: [stream] };
    const failed = deferred<EditResult>();
    const patch = deferred<EditResult>();
    const done = deferred<EditResult>();
    vi.mocked(saveVaultText).mockResolvedValueOnce({ status: "created", item: restored });
    vi.mocked(editVaultItem).mockReturnValueOnce(failed.promise).mockReturnValueOnce(patch.promise);
    vi.mocked(markVaultDone).mockReturnValueOnce(done.promise);
    const first = actions.editItem(a.id, { favorite: true });
    await tick();
    const restore = second.restoreItem({ ...c, watchLinks: [stream], note: "Keep", doneAt: a.createdAt });
    await tick();
    expect(editVaultItem).toHaveBeenLastCalledWith(c.id, { note: "Keep" });
    failed.resolve(invalid);
    await first;
    expect(invalidate).not.toHaveBeenCalled();
    patch.resolve(accepted({ ...restored, note: "Keep" }));
    await tick();
    expect(markVaultDone).toHaveBeenCalledWith(c.id, true);
    expect(fetchVault).not.toHaveBeenCalled();
    const final = { ...restored, note: "Keep", doneAt: a.createdAt };
    setServer([a, b, final]);
    done.resolve(accepted(final));
    expect(await restore).toBe(true);
    expect(current(c.id)).toEqual(final);
    expect(fetchVault).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight focus refetch and suppresses new focus/reconnect fetches while a write is pending", async () => {
    const { actions, client, key, current, setServer } = setup();
    const stale = deferred<VaultItemView[]>();
    vi.mocked(fetchVault).mockReturnValueOnce(stale.promise);
    await client.invalidateQueries({ queryKey: key, refetchType: "none" });
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await tick();
    expect(fetchVault).toHaveBeenCalledTimes(1);
    const write = deferred<EditResult>();
    vi.mocked(editVaultItem).mockReturnValueOnce(write.promise);
    const pending = actions.editItem(a.id, { title: "Updated" });
    await tick();
    expect(current(a.id)?.title).toBe("Updated");
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    client.getQueryCache().onOnline();
    await tick();
    expect(fetchVault).toHaveBeenCalledTimes(1);
    const final = { ...a, title: "Updated" };
    setServer([final, b]);
    write.resolve(accepted(final));
    await pending;
    stale.resolve([a, b]);
    await tick();
    expect(current(a.id)).toEqual(final);
    expect(fetchVault).toHaveBeenCalledTimes(2);
  });
});

describe("Vault restore links", () => {
  it("restores links atomically through the correct action even after a failed create and retry", async () => {
    const { actions, current, setServer } = setup([]);
    const deleted = { ...a, url: "https://www.imdb.com/title/tt0133093/", watchLinks: [stream, backup] };
    vi.mocked(saveVaultLink).mockResolvedValueOnce({ status: "limited" });
    expect(await actions.restoreItem(deleted)).toBe(false);
    expect(saveVaultLink).toHaveBeenCalledWith(deleted.url, { restore: true, watchLinks: deleted.watchLinks });
    expect(current(a.id)).toBeUndefined();
    const restored = { ...deleted, id: c.id };
    vi.mocked(saveVaultLink).mockImplementationOnce(async (): Promise<SaveLinkResult> => {
      setServer([restored]);
      return { status: "created", item: restored };
    });
    expect(await actions.restoreItem(deleted)).toBe(true);
    expect(saveVaultLink).toHaveBeenLastCalledWith(deleted.url, { restore: true, watchLinks: deleted.watchLinks });
    expect(current(c.id)).toEqual(restored);
    expect(editVaultItem).not.toHaveBeenCalled();
  });

  it("passes links for typed and TMDB restores", async () => {
    const { actions, setServer } = setup([]);
    const title = { ...a, tmdbId: 603, watchLinks: [stream] };
    const text = { ...b, watchLinks: [backup] };
    vi.mocked(saveVaultTitle).mockImplementationOnce(async () => { setServer([title]); return { status: "created", item: title }; });
    vi.mocked(saveVaultText).mockImplementationOnce(async () => { setServer([title, text]); return { status: "created", item: text }; });
    expect(await actions.restoreItem(title)).toBe(true);
    expect(await actions.restoreItem(text)).toBe(true);
    expect(saveVaultTitle).toHaveBeenCalledWith({ kind: title.kind, tmdbId: 603 }, { watchLinks: title.watchLinks });
    expect(saveVaultText).toHaveBeenCalledWith(text.title, text.kind, { watchLinks: text.watchLinks });
  });

  it("keeps the duplicate's existing links and avoids the follow-up patch", async () => {
    const { actions, current } = setup([{ ...b, watchLinks: [backup] }]);
    const existing = { ...b, watchLinks: [backup] };
    vi.mocked(saveVaultLink).mockResolvedValueOnce({ status: "duplicate", restored: false, item: existing });
    expect(await actions.restoreItem({ ...a, url: "https://example.com/title", note: "Old note", watchLinks: [stream] })).toBe(true);
    expect(current(b.id)).toEqual(existing);
    expect(editVaultItem).not.toHaveBeenCalled();
  });
});
