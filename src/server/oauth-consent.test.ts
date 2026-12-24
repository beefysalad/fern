import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { MCP_AREAS, type McpArea } from "@/lib/fern/api-token-shape";
import { approveConsent, forceConsentPrompt, searchToQuery } from "./oauth-consent";

const ALL = ["mcp:read", "mcp:write", "area:sleep", "area:money", "area:vault", "area:pages", "area:projects", "offline_access"];
const everything = { canWrite: true, areas: [...MCP_AREAS] };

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

  it("grants projects only when the client asked for it and the user chose it", async () => {
    const grant = async (requestedScopes: string[], areas: McpArea[]) =>
      (await approveConsent("u1", { clientId: "c", requestedScopes, chosen: { canWrite: true, areas } })).grantedScopes;
    expect(await grant(ALL, ["projects"])).toEqual(["mcp:read", "mcp:write", "area:projects"]);
    expect(await grant(ALL, ["sleep", "money", "vault", "pages"])).not.toContain("area:projects");
    expect(await grant(ALL.filter((s) => s !== "area:projects"), [...MCP_AREAS])).not.toContain("area:projects");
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

describe("forceConsentPrompt", () => {
  it("forces prompt=consent on an external authorize request and drops max_age", () => {
    const query: Record<string, unknown> = { prompt: "login", max_age: "0", client_id: "c" };
    forceConsentPrompt({ path: "/oauth2/authorize", method: "GET", query });
    expect(query).toEqual({ prompt: "consent", client_id: "c" });
    const body: Record<string, unknown> = { client_id: "c" };
    forceConsentPrompt({ path: "/oauth2/authorize", method: "POST", body });
    expect(body.prompt).toBe("consent");
  });

  it("refuses prompt=none from an external request", () => {
    expect(() => forceConsentPrompt({ path: "/oauth2/authorize", method: "GET", query: { prompt: "none" } })).toThrow();
  });

  it("leaves the plugin's internal re-entry alone: the consent POST body is not edited", () => {
    // The consent endpoint calls the authorize endpoint again inside the process, inheriting POST and the consent body.
    const body: Record<string, unknown> = { accept: true, scope: "mcp:read", oauth_query: "q" };
    const query: Record<string, unknown> = { prompt: "login" };
    forceConsentPrompt({ path: "/oauth2/authorize", method: "POST", body, query, authorizeSettings: { isAuthorize: false } } as never);
    forceConsentPrompt({ path: "/oauth2/authorize", method: "GET", body, query, authorizeSettings: {} } as never);
    expect(body).toEqual({ accept: true, scope: "mcp:read", oauth_query: "q" });
    expect(query).toEqual({ prompt: "login" });
  });
});
