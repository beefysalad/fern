import { afterEach, describe, expect, it, vi } from "vitest";
import { focusManager, QueryObserver } from "@tanstack/react-query";
import { createQueryClient, PREFERENCES_POLL_MS, QUERY_STALE_MS } from "./query-client";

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
