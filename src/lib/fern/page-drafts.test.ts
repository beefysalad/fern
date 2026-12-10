import { describe, expect, it } from "vitest";
import { clearDraft, findDrafts, draftsFingerprint, hasDrafts, hashContent, pruneDrafts, writeDraft, type DraftStore, type PageDraft } from "./page-drafts";

function memory(): DraftStore {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}
const draft = (over: Partial<PageDraft> = {}): PageDraft => ({ baseRevision: 3, hash: "h", title: "T", doc: [], at: 1000, ...over });

describe("page drafts", () => {
  it("hashes the same content the same way, and different content differently", () => {
    expect(hashContent("a", [{ id: "1" }])).toBe(hashContent("a", [{ id: "1" }]));
    expect(hashContent("a", [])).not.toBe(hashContent("b", []));
    expect(hashContent("a", [1])).not.toBe(hashContent("a", [2]));
  });
  it("keeps one draft per tab and ignores the caller's own tab", () => {
    const s = memory();
    writeDraft(s, "u1", "p1", "tabA", draft({ at: 1 }));
    writeDraft(s, "u1", "p1", "tabB", draft({ at: 2 }));
    expect(findDrafts(s, "u1", "p1", "tabA").map((d) => d.tabId)).toEqual(["tabB"]);
    expect(findDrafts(s, "u1", "p1", "tabZ").map((d) => d.tabId)).toEqual(["tabB", "tabA"]);
  });
  it("never shows another user's or another page's draft", () => {
    const s = memory();
    writeDraft(s, "u1", "p1", "t", draft());
    expect(findDrafts(s, "u2", "p1", "x")).toEqual([]);
    expect(findDrafts(s, "u1", "p2", "x")).toEqual([]);
    expect(findDrafts(s, "u1", "p1", "x")).toHaveLength(1);
  });
  it("clears a draft, skips damaged ones, and prunes anything older than 30 days", () => {
    const s = memory();
    writeDraft(s, "u1", "p1", "t", draft());
    clearDraft(s, "u1", "p1", "t");
    expect(findDrafts(s, "u1", "p1", "x")).toEqual([]);
    s.setItem("fern.page.draft.u1.p1.bad", "{nope");
    expect(findDrafts(s, "u1", "p1", "x")).toEqual([]);
    writeDraft(s, "u1", "p1", "old", draft({ at: 0 }));
    writeDraft(s, "u1", "p1", "new", draft({ at: 40 * 86_400_000 }));
    s.setItem("unrelated", "keep");
    pruneDrafts(s, 41 * 86_400_000);
    expect(findDrafts(s, "u1", "p1", "x").map((d) => d.tabId)).toEqual(["new"]);
    expect(s.getItem("fern.page.draft.u1.p1.bad")).toBeNull();
    expect(s.getItem("unrelated")).toBe("keep");
  });
});

describe("hasDrafts", () => {
  it("is true while any draft is stored and false once they are removed", () => {
    const store = memory();
    expect(hasDrafts(store)).toBe(false);
    writeDraft(store, "u", "p", "t", draft());
    expect(hasDrafts(store)).toBe(true);
    clearDraft(store, "u", "p", "t");
    expect(hasDrafts(store)).toBe(false);
  });
});

describe("draftsFingerprint", () => {
  it("changes when a draft is added, edited or removed, so a warning cannot cover newer text", () => {
    const s = memory();
    const empty = draftsFingerprint(s);
    writeDraft(s, "u", "p", "t", draft({ hash: "a" }));
    const one = draftsFingerprint(s);
    writeDraft(s, "u", "p", "t", draft({ hash: "b" }));
    const edited = draftsFingerprint(s);
    expect(new Set([empty, one, edited]).size).toBe(3);
    clearDraft(s, "u", "p", "t");
    expect(draftsFingerprint(s)).toBe(empty);
  });
});
