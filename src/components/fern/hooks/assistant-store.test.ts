import { describe, expect, it, vi } from "vitest";
import { ASSISTANT_KEY, createAssistantStore } from "./assistant-store";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    storage: { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) } as unknown as Storage,
  };
}

describe("createAssistantStore", () => {
  it("defaults to claude", () => {
    expect(createAssistantStore(() => fakeStorage().storage).get()).toBe("claude");
  });
  it("reads a stored value", () => {
    expect(createAssistantStore(() => fakeStorage({ [ASSISTANT_KEY]: "codex" }).storage).get()).toBe("codex");
  });
  it("treats a junk stored value as claude", () => {
    expect(createAssistantStore(() => fakeStorage({ [ASSISTANT_KEY]: "gpt" }).storage).get()).toBe("claude");
  });
  it("saves a change and tells every subscriber once", () => {
    const f = fakeStorage();
    const store = createAssistantStore(() => f.storage);
    const a = vi.fn();
    const b = vi.fn();
    store.subscribe(a);
    store.subscribe(b);
    store.set("codex");
    expect(store.get()).toBe("codex");
    expect(f.data[ASSISTANT_KEY]).toBe("codex");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    store.set("codex");
    expect(a).toHaveBeenCalledTimes(1);
  });
  it("stops notifying after unsubscribe", () => {
    const store = createAssistantStore(() => fakeStorage().storage);
    const a = vi.fn();
    const off = store.subscribe(a);
    off();
    store.set("codex");
    expect(a).not.toHaveBeenCalled();
  });
  it("follows a storage event from another tab", () => {
    const f = fakeStorage();
    const store = createAssistantStore(() => f.storage);
    const a = vi.fn();
    store.subscribe(a);
    f.data[ASSISTANT_KEY] = "codex";
    store.onStorage(ASSISTANT_KEY);
    expect(store.get()).toBe("codex");
    expect(a).toHaveBeenCalledTimes(1);
    store.onStorage("other");
    expect(a).toHaveBeenCalledTimes(1);
    delete f.data[ASSISTANT_KEY];
    store.onStorage(null);
    expect(store.get()).toBe("claude");
  });
  it("keeps working in memory when storage throws", () => {
    const boom = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } } as unknown as Storage;
    const store = createAssistantStore(() => boom);
    const a = vi.fn();
    store.subscribe(a);
    expect(store.get()).toBe("claude");
    store.set("codex");
    expect(store.get()).toBe("codex");
    expect(a).toHaveBeenCalledTimes(1);
  });
  it("works with no storage at all", () => {
    const store = createAssistantStore(() => null);
    store.set("codex");
    expect(store.get()).toBe("codex");
  });
});
