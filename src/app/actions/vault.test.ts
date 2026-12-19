import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

const session = vi.hoisted(() => ({ id: "" }));
const upstream = vi.hoisted(() => ({ find: vi.fn(), details: vi.fn(), preview: vi.fn() }));
vi.mock("@/server/tmdb", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/tmdb")>(),
  findByImdbId: upstream.find,
  getTitleDetails: upstream.details,
}));
vi.mock("@/server/link-preview", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/link-preview")>(),
  previewLink: upstream.preview,
}));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({ requireUser: async () => ({ id: session.id }) }));
import { editVaultItem, markVaultDone, removeVaultItem, saveVaultLink, saveVaultText, saveVaultTitle, setVaultWatchLink } from "./vault";

beforeEach(async () => { await resetDb(); session.id = (await makeUser()).id; });
afterEach(() => vi.resetAllMocks());

const watchLinks = [{ label: " Stream ", url: "https://WATCH.example/" }];
const normalized = [{ label: "Stream", url: "https://watch.example/" }];

describe("vault actions", () => {
  it("editVaultItem maps validation, TMDB kind change and missing items to results", async () => {
    const tmdb = await testDb.vaultItem.create({ data: { userId: session.id, kind: "MOVIE", title: "Matrix", tmdbId: 603 } });
    const own = await testDb.vaultItem.create({ data: { userId: session.id, kind: "VIDEO", title: "Clip" } });
    expect(await editVaultItem(tmdb.id, { kind: "SERIES" })).toEqual({ ok: false, rejected: "invalid" });
    expect(await editVaultItem(own.id, { title: "" })).toEqual({ ok: false, rejected: "invalid" });
    expect(await editVaultItem(own.id, { lengthMins: 0 })).toEqual({ ok: false, rejected: "invalid" });
    expect(await editVaultItem(own.id, { nope: 1 } as never)).toEqual({ ok: false, rejected: "invalid" });
    expect(await editVaultItem("missing-id", { title: "x" })).toEqual({ ok: false, rejected: "missing" });
    const ok = await editVaultItem(own.id, { title: " Renamed ", lengthMins: 12 });
    expect(ok).toMatchObject({ ok: true, item: { title: "Renamed", lengthMins: 12 } });
  });

  it("a typed title with NUL comes back as invalid from save and edit, never a throw", async () => {
    const own = await testDb.vaultItem.create({ data: { userId: session.id, kind: "VIDEO", title: "Clip" } });
    expect(await saveVaultText("Du\u0000ne")).toEqual({ status: "invalid" });
    expect(await editVaultItem(own.id, { title: "Cl\u0000ip" })).toEqual({ ok: false, rejected: "invalid" });
    expect(await testDb.vaultItem.findUniqueOrThrow({ where: { id: own.id } })).toMatchObject({ title: "Clip" });
  });

  it("another user's item is missing and untouched", async () => {
    const other = await makeUser();
    const theirs = await testDb.vaultItem.create({ data: { userId: other.id, kind: "VIDEO", title: "Theirs" } });
    expect(await markVaultDone(theirs.id, true)).toEqual({ ok: false, rejected: "missing" });
    expect(await removeVaultItem(theirs.id)).toEqual({ ok: false, rejected: "missing" });
    expect(await testDb.vaultItem.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({ doneAt: null });
  });

  it("saveVaultTitle rejects a non-integer id before any lookup", async () => {
    expect(await saveVaultTitle({ kind: "MOVIE", tmdbId: 1.5 })).toEqual({ status: "unavailable" });
    expect(await saveVaultTitle({ kind: "MOVIE", tmdbId: "603" } as never)).toEqual({ status: "unavailable" });
  });
});

describe("watch link actions", () => {
  it("edits the whole watch link list, accepts omitted labels and maps bad entries to invalid", async () => {
    const own = await testDb.vaultItem.create({ data: { userId: session.id, kind: "VIDEO", title: "Clip" } });
    expect(await editVaultItem(own.id, { watchLinks })).toMatchObject({ ok: true, item: { watchLinks: normalized } });
    expect(await editVaultItem(own.id, { watchLinks: [{ url: "https://example.com" }] } as never)).toMatchObject({
      ok: true, item: { watchLinks: [{ label: null, url: "https://example.com/" }] },
    });
    for (const invalid of [
      [{ label: null, url: "ftp://example.com/" }],
      [{ label: "x".repeat(41), url: "https://example.com/" }],
      [{ label: null, url: "https://example.com/", extra: true }],
    ]) expect(await editVaultItem(own.id, { watchLinks: invalid })).toEqual({ ok: false, rejected: "invalid" });
    expect(await editVaultItem(own.id, { watchLinks: [] })).toMatchObject({ ok: true, item: { watchLinks: [] } });
  });

  it("sets and clears the default, returning the freshly saved item", async () => {
    const own = await testDb.vaultItem.create({ data: {
      userId: session.id, kind: "VIDEO", title: "Clip",
      watchLinks: [...normalized, { label: "Backup", url: "https://backup.example/" }],
    } });
    expect(await setVaultWatchLink(own.id, "https://NEW.example")).toMatchObject({
      ok: true, item: { watchLinks: [{ label: "Stream", url: "https://new.example/" }, { label: "Backup", url: "https://backup.example/" }] },
    });
    expect(await setVaultWatchLink(own.id, null)).toMatchObject({
      ok: true, item: { watchLinks: [{ label: "Backup", url: "https://backup.example/" }] },
    });
    expect(await setVaultWatchLink(own.id, "invalid")).toEqual({ ok: false, rejected: "invalid" });
    expect(await setVaultWatchLink("", null)).toEqual({ ok: false, rejected: "invalid" });
    expect(await setVaultWatchLink("missing-id", null)).toEqual({ ok: false, rejected: "missing" });
    const other = await makeUser();
    const theirs = await testDb.vaultItem.create({ data: { userId: other.id, kind: "VIDEO", title: "Theirs" } });
    expect(await setVaultWatchLink(theirs.id, "https://example.com")).toEqual({ ok: false, rejected: "missing" });
    expect(await testDb.vaultItem.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({ watchLinks: [] });
  });

  it("forwards options to the title, text and link intake actions", async () => {
    const imdb = "https://www.imdb.com/title/tt0133093/";
    upstream.details.mockResolvedValue({ kind: "MOVIE", tmdbId: 603, title: "The Matrix", year: 1999, posterPath: "/p.jpg", lengthMins: 136 });
    upstream.preview.mockResolvedValue({ kind: "ARTICLE", url: imdb, urlKey: "www.imdb.com/title/tt0133093", title: "IMDb", sourceHost: "www.imdb.com", imageUrl: null, lengthMins: null });
    expect(await saveVaultTitle({ kind: "MOVIE", tmdbId: 603 }, { watchLinks })).toMatchObject({
      status: "created", item: { watchLinks: normalized },
    });
    expect(await saveVaultText("Typed", "SERIES", { watchLinks })).toMatchObject({
      status: "created", item: { kind: "SERIES", watchLinks: normalized },
    });
    expect(await saveVaultLink(imdb, { watchLinks, restore: true })).toMatchObject({
      status: "created", item: { kind: "ARTICLE", url: imdb, watchLinks: normalized },
    });
    expect(upstream.find).not.toHaveBeenCalled();
    expect(upstream.preview).toHaveBeenCalledOnce();
  });

  it("rejects invalid watch links through every save action before any upstream request", async () => {
    const opts = { watchLinks: [{ label: null, url: "invalid" }] };
    expect(await saveVaultTitle({ kind: "MOVIE", tmdbId: 603 }, opts)).toEqual({ status: "invalid" });
    expect(await saveVaultLink("https://www.imdb.com/title/tt0133093/", opts)).toEqual({ status: "invalid" });
    expect(await saveVaultText("Typed", "MOVIE", opts)).toEqual({ status: "invalid" });
    for (const fn of Object.values(upstream)) expect(fn).not.toHaveBeenCalled();
    expect(await testDb.vaultItem.count()).toBe(0);
  });
});
