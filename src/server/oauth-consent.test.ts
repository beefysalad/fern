import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { approveConsent, searchToQuery } from "./oauth-consent";

const ALL = ["mcp:read", "mcp:write", "area:sleep", "area:money", "area:vault", "area:pages", "offline_access"];
const everything = { canWrite: true, areas: ["sleep", "money", "vault", "pages"] as ("sleep" | "money" | "vault" | "pages")[] };

describe("approveConsent", () => {
  it("never grants write when the user chose read-only, even if the client asked for it", async () => {
    const { grantedScopes, scope } = await approveConsent("u1", { clientId: "c", requestedScopes: ALL, chosen: { canWrite: false, areas: ["sleep"] } });
    expect(grantedScopes).toEqual(["mcp:read", "area:sleep"]);
    expect(scope).toBe("mcp:read area:sleep offline_access");
  });

  it("never grants an area the client did not ask for", async () => {
    const { grantedScopes } = await approveConsent("u1", { clientId: "c", requestedScopes: ["mcp:read", "area:sleep"], chosen: everything });
    expect(grantedScopes).toEqual(["mcp:read", "area:sleep"]);
  });

  it("never grants write the client did not ask for", async () => {
    const { grantedScopes } = await approveConsent("u1", { clientId: "c", requestedScopes: ["mcp:read", "area:money"], chosen: everything });
    expect(grantedScopes).toEqual(["mcp:read", "area:money"]);
  });

  it("drops scopes Fern does not know", async () => {
    const { grantedScopes, scope } = await approveConsent("u1", { clientId: "c", requestedScopes: ["mcp:read", "openid", "area:everything", "admin"], chosen: everything });
    expect(grantedScopes).toEqual(["mcp:read"]);
    expect(scope).toBe("mcp:read");
  });

  it("grants no area when the user chose none", async () => {
    const { grantedScopes } = await approveConsent("u1", { clientId: "c", requestedScopes: ALL, chosen: { canWrite: true, areas: [] } });
    expect(grantedScopes).toEqual(["mcp:read", "mcp:write"]);
    expect(grantedScopes.some((s) => s.startsWith("area:"))).toBe(false);
  });

  it("keeps offline_access only when the client asked for it, and never as a Fern scope", async () => {
    const asked = await approveConsent("u1", { clientId: "c", requestedScopes: ALL, chosen: everything });
    expect(asked.grantedScopes).not.toContain("offline_access");
    expect(asked.scope.split(" ")).toContain("offline_access");
    const notAsked = await approveConsent("u1", { clientId: "c", requestedScopes: ["mcp:read"], chosen: everything });
    expect(notAsked.scope).toBe("mcp:read");
  });

  it("refuses when there is nothing to grant or no user", async () => {
    await expect(approveConsent("u1", { clientId: "c", requestedScopes: ["area:sleep"], chosen: { canWrite: false, areas: [] } })).rejects.toThrow();
    await expect(approveConsent("", { clientId: "c", requestedScopes: ALL, chosen: everything })).rejects.toThrow();
  });
});

describe("searchToQuery", () => {
  it("keeps repeated keys and encodes values again", () => {
    const q = searchToQuery({ client_id: "a b", ba_param: ["x", "y"], gone: undefined, sig: "p+q/r=" });
    const back = new URLSearchParams(q);
    expect(back.get("client_id")).toBe("a b");
    expect(back.getAll("ba_param")).toEqual(["x", "y"]);
    expect(back.has("gone")).toBe(false);
    expect(back.get("sig")).toBe("p+q/r=");
  });
});
