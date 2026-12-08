import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { createTokenMutationOptions } from "./mcp-token-mutation";

const SECRET = "fern_plain_secret";
const cacheHoldsSecret = (qc: QueryClient) => JSON.stringify(qc.getMutationCache().getAll().map((m) => m.state)).includes(SECRET);

describe("create token mutation", () => {
  it("leaves no plain token in the mutation cache after reset", async () => {
    const qc = new QueryClient();
    const obs = new MutationObserver(qc, createTokenMutationOptions(async () => ({ id: "1", token: SECRET })));
    let got: string | undefined;
    await obs.mutate(undefined).then((r) => { got = r.token; });
    expect(got).toBe(SECRET);
    expect(cacheHoldsSecret(qc)).toBe(true); // while observed, as the hook would hold it
    obs.reset();
    await new Promise((r) => setTimeout(r, 10));
    expect(cacheHoldsSecret(qc)).toBe(false);
    expect(qc.getMutationCache().getAll()).toHaveLength(0);
  });
});
