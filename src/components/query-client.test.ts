import { afterEach, describe, expect, it, vi } from "vitest";
import { focusManager, QueryObserver } from "@tanstack/react-query";
import { createQueryClient, PREFERENCES_POLL_MS, QUERY_STALE_MS, seedIfEmpty } from "./query-client";

const key = ["probe"];
let client: ReturnType<typeof createQueryClient>;
afterEach(() => {
  client?.unmount();
  focusManager.setFocused(undefined);
});

describe("createQueryClient", () => {
  it("uses a one-minute stale time and polls preferences every five minutes", () => {
    expect(createQueryClient().getDefaultOptions().queries!.staleTime).toBe(60_000);
    expect(QUERY_STALE_MS).toBe(60_000);
    expect(PREFERENCES_POLL_MS).toBe(300_000);
  });

  it("does not refetch on mount while data is fresh", async () => {
    client = createQueryClient();
    const queryFn = vi.fn().mockResolvedValue("x");
    client.setQueryData(key, "d");
    const observer = new QueryObserver(client, { queryKey: key, queryFn });
    const unsub = observer.subscribe(() => {});
    await Promise.resolve();
    expect(queryFn).not.toHaveBeenCalled();
    unsub();
  });

  it("does not refetch on focus while fresh", async () => {
    client = createQueryClient();
    client.mount();
    const queryFn = vi.fn().mockResolvedValue("x");
    client.setQueryData(key, "d");
    const observer = new QueryObserver(client, { queryKey: key, queryFn });
    const unsub = observer.subscribe(() => {});
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await Promise.resolve();
    expect(queryFn).not.toHaveBeenCalled();
    unsub();
  });

  it("refetches once on focus when stale", async () => {
    client = createQueryClient();
    client.mount();
    const queryFn = vi.fn().mockResolvedValue("x");
    client.setQueryData(key, "d", { updatedAt: Date.now() - 61_000 });
    const observer = new QueryObserver(client, { queryKey: key, queryFn, refetchOnMount: false });
    const unsub = observer.subscribe(() => {});
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await Promise.resolve();
    expect(queryFn).toHaveBeenCalledTimes(1);
    unsub();
  });
});

describe("seedIfEmpty", () => {
  it("seeds an empty key so a new observer does not fetch", async () => {
    client = createQueryClient();
    expect(seedIfEmpty(client, key, "seed")).toBe(true);
    const queryFn = vi.fn().mockResolvedValue("x");
    const observer = new QueryObserver(client, { queryKey: key, queryFn });
    const unsub = observer.subscribe(() => {});
    await Promise.resolve();
    expect(queryFn).not.toHaveBeenCalled();
    expect(client.getQueryData(key)).toBe("seed");
    unsub();
  });

  it("does not write while a fetch is in flight", async () => {
    client = createQueryClient();
    let resolve!: (v: string) => void;
    const queryFn = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    const observer = new QueryObserver(client, { queryKey: key, queryFn });
    const unsub = observer.subscribe(() => {});
    expect(seedIfEmpty(client, key, "seed")).toBe(false);
    resolve("fetched");
    await vi.waitFor(() => expect(client.getQueryData(key)).toBe("fetched"));
    unsub();
  });

  it("leaves existing data alone", () => {
    client = createQueryClient();
    client.setQueryData(key, "d");
    expect(seedIfEmpty(client, key, "seed")).toBe(false);
    expect(client.getQueryData(key)).toBe("d");
  });
});
