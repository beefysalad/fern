import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { PAGE_LIMITS } from "@/lib/fern/page-doc";
import { createPage, createPageUnder, deletePageForever, getPage, listPageTree, listTrash, movePage, pinPage, reorderPages, restorePage, savePage, searchPages, trashPage } from "./pages";

const props = { backgroundColor: "default", textColor: "default", textAlignment: "left" };
const doc = (text: string) => [{ id: "b1", type: "paragraph", props, content: [{ type: "text", text, styles: {} }], children: [] }];
const person = async () => (await makeUser()).id;
const gone = /page not found/i;

beforeEach(resetDb);

describe("pages: ownership", () => {
  it("user A cannot read, save, move, pin, trash, restore, delete or search user B's pages", async () => {
    const a = await person(), b = await person();
    const secret = await createPage(b, { title: "Secret" });
    await savePage(b, secret.id, { doc: doc("needle"), baseRevision: 1, saveId: "s1" });
    const mine = await createPage(a, { title: "Mine" });
    expect(await listPageTree(a)).toHaveLength(1);
    await expect(getPage(a, secret.id)).rejects.toThrow(gone);
    await expect(savePage(a, secret.id, { title: "x", baseRevision: 2, saveId: "s2" })).rejects.toThrow(gone);
    await expect(movePage(a, secret.id, { parentId: null, position: 0 })).rejects.toThrow(gone);
    await expect(movePage(a, mine.id, { parentId: secret.id, position: 0 })).rejects.toThrow(gone);
    await expect(createPage(a, { parentId: secret.id })).rejects.toThrow(gone);
    await expect(pinPage(a, secret.id, true)).rejects.toThrow(gone);
    await expect(trashPage(a, secret.id)).rejects.toThrow(gone);
    await trashPage(b, secret.id);
    await expect(restorePage(a, secret.id)).rejects.toThrow(gone);
    await expect(deletePageForever(a, secret.id)).rejects.toThrow(gone);
    expect(await listTrash(a)).toEqual([]);
    expect(await searchPages(a, "needle")).toEqual([]);
    expect((await getPage(b, secret.id).catch(() => null))).toBeNull(); // Trashed for its owner.
    expect(await listTrash(b)).toHaveLength(1);
    expect(await testDb.page.count({ where: { userId: b } })).toBe(1);
  });
});

describe("pages: tree", () => {
  it("creates nested pages in order and lists them lightly, without bodies", async () => {
    const u = await person();
    const work = await createPage(u, { title: "Work" });
    await createPage(u, { title: "Journal" });
    await createPage(u, { parentId: work.id, title: "Notes" });
    const rows = await listPageTree(u);
    const by = (title: string) => rows.find((r) => r.title === title)!;
    expect([by("Work").position, by("Journal").position]).toEqual([0, 1]);
    expect(by("Notes")).toMatchObject({ parentId: work.id, position: 0 });
    expect(rows[0]).not.toHaveProperty("doc");
    expect((await createPage(u)).id).toBeTruthy();
    expect((await getPage(u, work.id)).doc).toEqual([]);
  });

  it("keeps sibling positions unique under concurrent creates", async () => {
    const u = await person();
    await Promise.all(Array.from({ length: 8 }, (_, i) => createPage(u, { title: `P${i}` })));
    const positions = (await listPageTree(u)).map((p) => p.position).sort((x, y) => x - y);
    expect(positions).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("limits depth to six levels and pages per account", async () => {
    const u = await person();
    let parent: string | undefined;
    for (let level = 1; level <= PAGE_LIMITS.treeDepth; level++) parent = (await createPage(u, { parentId: parent, title: `L${level}` })).id;
    await expect(createPage(u, { parentId: parent })).rejects.toThrow(/six levels/);
    const v = await person();
    await testDb.page.createMany({ data: Array.from({ length: PAGE_LIMITS.pagesPerAccount }, (_, i) => ({ userId: v, title: `p${i}` })) });
    await expect(createPage(v)).rejects.toThrow(/limit/);
  });

  it("moves and reorders, and refuses cycles and too-deep moves", async () => {
    const u = await person();
    const a = await createPage(u, { title: "A" }), b = await createPage(u, { parentId: a.id, title: "B" }), c = await createPage(u, { parentId: b.id, title: "C" });
    await expect(movePage(u, a.id, { parentId: a.id, position: 0 })).rejects.toThrow(/inside itself/);
    await expect(movePage(u, a.id, { parentId: c.id, position: 0 })).rejects.toThrow(/inside itself/);
    const d = await createPage(u, { title: "D" });
    await movePage(u, c.id, { parentId: d.id, position: 0 });
    expect((await getPage(u, c.id)).parentId).toBe(d.id);
    await movePage(u, d.id, { parentId: a.id, position: 0 });
    const kids = (await listPageTree(u)).filter((p) => p.parentId === a.id).map((p) => p.title);
    expect(kids).toEqual(["D", "B"]);
    await reorderPages(u, a.id, [(await listPageTree(u)).find((p) => p.title === "B")!.id, d.id]);
    expect((await listPageTree(u)).filter((p) => p.parentId === a.id).map((p) => p.title)).toEqual(["B", "D"]);
    await expect(reorderPages(u, a.id, [d.id])).rejects.toThrow(/order/);
    // A chain of six cannot take another level.
    let tip = d.id;
    for (let i = 0; i < 4; i++) tip = (await createPage(u, { parentId: tip })).id;
    const loose = await createPage(u, { title: "Loose" });
    await expect(movePage(u, a.id, { parentId: loose.id, position: 0 })).rejects.toThrow(/six levels/);
  });

  it("two concurrent moves that would form a cycle cannot both succeed", async () => {
    const u = await person();
    const a = await createPage(u, { title: "A" }), b = await createPage(u, { title: "B" });
    const results = await Promise.allSettled([movePage(u, a.id, { parentId: b.id, position: 0 }), movePage(u, b.id, { parentId: a.id, position: 0 })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await listPageTree(u);
    expect(rows.filter((r) => r.parentId === null)).toHaveLength(1);
  });

  it("moves to the end of another parent or the top level with a large position", async () => {
    const u = await person();
    const a = await createPage(u, { title: "A" }), b = await createPage(u, { title: "B" }), c = await createPage(u, { parentId: a.id, title: "C" });
    await movePage(u, b.id, { parentId: a.id, position: 9999 });
    await movePage(u, c.id, { parentId: null, position: 9999 });
    expect((await getPage(u, b.id)).parentId).toBe(a.id);
    expect((await getPage(u, c.id)).parentId).toBeNull();
  });

  it("pinning and reordering do not change when a page was last edited", async () => {
    const u = await person();
    const a = await createPage(u, { title: "A" }), b = await createPage(u, { title: "B" });
    const before = (await getPage(u, a.id)).updatedAt;
    await new Promise((r) => setTimeout(r, 20));
    await pinPage(u, a.id, true);
    await reorderPages(u, null, [b.id, a.id]);
    expect((await getPage(u, a.id)).updatedAt).toEqual(before);
    expect((await getPage(u, a.id)).position).toBe(1);
  });

  it("trash, restore and move do not make a page look freshly edited", async () => {
    const u = await person();
    const a = await createPage(u, { title: "A" }), b = await createPage(u, { title: "B" });
    const before = (await getPage(u, a.id)).updatedAt;
    await new Promise((r) => setTimeout(r, 20));
    await movePage(u, a.id, { parentId: b.id, position: 0 });
    await trashPage(u, a.id);
    await restorePage(u, a.id);
    expect((await getPage(u, a.id)).updatedAt).toEqual(before);
  });

  it("pins and unpins", async () => {
    const u = await person();
    const p = await createPage(u, { title: "P" });
    await pinPage(u, p.id, true);
    expect((await getPage(u, p.id)).pinnedToday).toBe(true);
    await pinPage(u, p.id, false);
    expect((await getPage(u, p.id)).pinnedToday).toBe(false);
  });
});

describe("pages: saving", () => {
  it("saves a title and document, bumps the revision and keeps a plain text copy", async () => {
    const u = await person();
    const p = await createPage(u);
    expect(await savePage(u, p.id, { title: "  Q1   notes ", doc: doc("hello world"), baseRevision: 1, saveId: "a" })).toEqual({ ok: true, revision: 2 });
    const page = await getPage(u, p.id);
    expect(page.title).toBe("Q1 notes");
    expect(page.revision).toBe(2);
    expect((await testDb.page.findUniqueOrThrow({ where: { id: p.id } })).plainText).toBe("hello world");
    expect(await savePage(u, p.id, { title: "Renamed", baseRevision: 2, saveId: "b" })).toEqual({ ok: true, revision: 3 });
    expect((await getPage(u, p.id)).doc).toEqual(page.doc); // A title-only save keeps the document.
  });

  it("returns a conflict, and writes nothing, when the revision moved", async () => {
    const u = await person();
    const p = await createPage(u);
    await savePage(u, p.id, { doc: doc("first"), baseRevision: 1, saveId: "a" });
    const result = await savePage(u, p.id, { doc: doc("stale"), baseRevision: 1, saveId: "b" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.latest.revision).toBe(2);
    expect((await testDb.page.findUniqueOrThrow({ where: { id: p.id } })).plainText).toBe("first");
  });

  it("treats a retry of a save that already committed as a success", async () => {
    const u = await person();
    const p = await createPage(u);
    await savePage(u, p.id, { doc: doc("once"), baseRevision: 1, saveId: "same" });
    expect(await savePage(u, p.id, { doc: doc("once"), baseRevision: 1, saveId: "same" })).toEqual({ ok: true, revision: 2 });
    expect((await getPage(u, p.id)).revision).toBe(2);
  });

  it("rejects bad documents and writes nothing", async () => {
    const u = await person();
    const p = await createPage(u);
    const evil = [{ id: "x", type: "paragraph", props, content: [{ type: "link", href: "javascript:alert(1)", content: [] }], children: [] }];
    await expect(savePage(u, p.id, { doc: evil, baseRevision: 1, saveId: "a" })).rejects.toThrow(/invalid block/i);
    await expect(savePage(u, p.id, { baseRevision: 1, saveId: "a" })).rejects.toThrow(/nothing/i);
    await expect(savePage(u, p.id, { title: "x".repeat(201), baseRevision: 1, saveId: "a" })).rejects.toThrow();
    expect((await getPage(u, p.id)).revision).toBe(1);
  });
});

describe("pages: trash", () => {
  async function branch(u: string) {
    const parent = await createPage(u, { title: "Parent" });
    const child = await createPage(u, { parentId: parent.id, title: "Child" });
    const grand = await createPage(u, { parentId: child.id, title: "Grand" });
    const other = await createPage(u, { title: "Other" });
    return { parent, child, grand, other };
  }

  it("hides the whole branch, lists it once, and restores it under its parent", async () => {
    const u = await person();
    const { parent, child, grand, other } = await branch(u);
    await trashPage(u, child.id);
    expect((await listPageTree(u)).map((p) => p.title).sort()).toEqual(["Other", "Parent"]);
    await expect(getPage(u, grand.id)).rejects.toThrow(gone);
    expect(await listTrash(u)).toMatchObject([{ id: child.id, title: "Child", pageCount: 2 }]);
    await restorePage(u, child.id);
    expect((await listPageTree(u)).map((p) => p.title).sort()).toEqual(["Child", "Grand", "Other", "Parent"]);
    expect((await getPage(u, child.id)).parentId).toBe(parent.id);
    expect((await getPage(u, grand.id)).parentId).toBe(child.id);
    expect((await getPage(u, other.id)).position).toBeGreaterThanOrEqual(0);
    expect(await listTrash(u)).toEqual([]);
  });

  it("never shows a trashed child under a live parent, and restores to the top level when the parent is gone", async () => {
    const u = await person();
    const { parent, child } = await branch(u);
    await trashPage(u, child.id);
    await trashPage(u, parent.id);
    expect(await listTrash(u)).toHaveLength(2);
    await restorePage(u, child.id);
    expect((await getPage(u, child.id)).parentId).toBeNull();
    expect((await listPageTree(u)).some((p) => p.id === parent.id)).toBe(false);
    await restorePage(u, parent.id);
    expect((await getPage(u, parent.id)).parentId).toBeNull();
  });

  it("deletes forever only trashed branches, and removes every page in them", async () => {
    const u = await person();
    const { parent, child } = await branch(u);
    await expect(deletePageForever(u, parent.id)).rejects.toThrow(gone); // Not in the trash yet.
    await trashPage(u, parent.id);
    await expect(deletePageForever(u, child.id)).rejects.toThrow(gone); // Only the trashed root can be deleted.
    await deletePageForever(u, parent.id);
    expect(await testDb.page.count({ where: { userId: u } })).toBe(1); // Only "Other" is left.
    await expect(restorePage(u, parent.id)).rejects.toThrow(gone);
  });

  it("deleting a branch forever keeps a child that was trashed on its own earlier", async () => {
    const u = await person();
    const { parent, child } = await branch(u);
    await trashPage(u, child.id);
    await trashPage(u, parent.id);
    await deletePageForever(u, parent.id);
    expect(await listTrash(u)).toMatchObject([{ id: child.id, pageCount: 2 }]);
    await restorePage(u, child.id);
    expect((await getPage(u, child.id)).parentId).toBeNull();
  });

  it("refuses to restore past the page limit", async () => {
    const u = await person();
    const p = await createPage(u, { title: "P" });
    await trashPage(u, p.id);
    await testDb.page.createMany({ data: Array.from({ length: PAGE_LIMITS.pagesPerAccount }, (_, i) => ({ userId: u, title: `f${i}` })) });
    await expect(restorePage(u, p.id)).rejects.toThrow(/limit/);
  });

  it("a trashed page cannot be saved, pinned or moved", async () => {
    const u = await person();
    const p = await createPage(u);
    await trashPage(u, p.id);
    await expect(savePage(u, p.id, { title: "x", baseRevision: 1, saveId: "a" })).rejects.toThrow(gone);
    await expect(pinPage(u, p.id, true)).rejects.toThrow(gone);
    await expect(movePage(u, p.id, { parentId: null, position: 0 })).rejects.toThrow(gone);
  });
});

describe("pages: search", () => {
  it("matches titles and body text, case-insensitively, and skips trashed pages", async () => {
    const u = await person();
    const a = await createPage(u, { title: "Roadmap" });
    const b = await createPage(u, { title: "Journal" });
    await savePage(u, b.id, { doc: doc("Went to the Market today"), baseRevision: 1, saveId: "a" });
    expect((await searchPages(u, "road")).map((h) => h.id)).toEqual([a.id]);
    expect((await searchPages(u, "MARKET"))[0]).toMatchObject({ id: b.id, preview: "Went to the Market today" });
    expect((await searchPages(u, "100%"))).toEqual([]); // Wildcards are literal.
    await trashPage(u, b.id);
    expect(await searchPages(u, "market")).toEqual([]);
    await expect(searchPages(u, "   ")).rejects.toThrow();
  });
});

describe("pages: text PostgreSQL cannot store", () => {
  it("saves a title and document with NUL characters by dropping them, instead of failing every retry", async () => {
    const u = await person();
    const p = await createPage(u, { title: "Pasted\u0000 title" });
    expect(await savePage(u, p.id, { title: "A\u0000B", doc: doc("Hello\u0000world"), baseRevision: 1, saveId: "nul" })).toEqual({ ok: true, revision: 2 });
    const saved = await getPage(u, p.id);
    expect(saved.title).toBe("AB");
    expect(JSON.stringify(saved.doc)).not.toContain("\\u0000");
    expect(JSON.stringify(saved.doc)).toContain("Helloworld");
  });
});

describe("createPageUnder", () => {
  it("creates the parent once and puts every page under it, even when two saves run at once", async () => {
    const a = await person();
    await Promise.all([
      createPageUnder(a, "Briefings", { title: "Monday", doc: doc("one") }),
      createPageUnder(a, "Briefings", { title: "Tuesday", doc: doc("two") }),
    ]);
    const tree = await listPageTree(a);
    const parents = tree.filter((p) => p.parentId === null && p.title === "Briefings");
    expect(parents).toHaveLength(1);
    expect(tree.filter((p) => p.parentId === parents[0].id).map((p) => p.title).sort()).toEqual(["Monday", "Tuesday"]);
  });
  it("reuses a top-level page of that name, ignoring case, and keeps the content", async () => {
    const a = await person();
    const own = await createPage(a, { title: " briefings " });
    const { id } = await createPageUnder(a, "Briefings", { title: "Wednesday", doc: doc("needle") });
    expect((await getPage(a, id)).parentId).toBe(own.id);
    expect((await searchPages(a, "needle")).map((h) => h.id)).toEqual([id]);
    expect((await listPageTree(a)).filter((p) => p.title.trim().toLowerCase() === "briefings")).toHaveLength(1);
  });
  it("leaves nothing behind when the content is refused", async () => {
    const a = await person();
    await expect(createPageUnder(a, "Briefings", { title: "Bad", doc: "not a document" })).rejects.toThrow();
    expect(await listPageTree(a)).toHaveLength(0);
  });
});
