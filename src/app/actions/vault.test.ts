import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

const session = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({ requireUser: async () => ({ id: session.id }) }));
import { editVaultItem, markVaultDone, removeVaultItem, saveVaultText, saveVaultTitle } from "./vault";

beforeEach(async () => { await resetDb(); session.id = (await makeUser()).id; });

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
