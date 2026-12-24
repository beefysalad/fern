import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/oauth-consent", () => ({ allowConsentAction: vi.fn(), denyConsentAction: vi.fn() }));
vi.mock("@/app/actions/oauth-grants", () => ({ disconnectUnusedAction: vi.fn(), fetchGrantsAction: vi.fn(), revokeGrantAction: vi.fn() }));
vi.mock("@/app/actions/api-tokens", () => ({ createTokenAction: vi.fn(), listTokensAction: vi.fn(), revokeTokenAction: vi.fn(), tokenActivityAction: vi.fn() }));
vi.mock("../hooks/account", () => ({ useAccountDay: () => ({ userId: "u1" }) }));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn() }) }));
// Rows start closed; show what is inside them.
vi.mock("./connection-row", () => ({ ConnectionRow: ({ children }: { children: ReactNode }) => <li>{children}</li> }));

import type { McpArea } from "@/lib/fern/api-token-shape";
import { qk } from "../../query-keys";
import { McpApps } from "./mcp-apps";
import { McpTokens } from "./mcp-tokens";
import { OAuthConsent } from "./oauth-consent";

const OLD: McpArea[] = ["sleep", "money", "vault", "pages"];
const at = new Date("2026-12-20T00:00:00Z");

function withData(key: readonly unknown[], data: unknown, page: ReactNode) {
  const client = new QueryClient();
  client.setQueryData(key, data);
  return renderToStaticMarkup(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
}

describe("Projects on the consent page", () => {
  const page = (areas: McpArea[]) =>
    renderToStaticMarkup(<OAuthConsent clientName="Claude Code" redirectHost="127.0.0.1" email="me@fern.test" requested={{ canWrite: true, areas }} oauthQuery="q" />);

  it("says what Projects covers when the app asked for it", () => {
    const html = page([...OLD, "projects"]);
    expect(html).toContain("Projects");
    expect(html).toContain("Your projects, tickets and their notes");
    expect(html).not.toContain("Not requested by this app");
  });

  it("shows Projects off and locked when the app did not ask for it", () => {
    const html = page(OLD);
    expect(html.match(/Not requested by this app/g)).toHaveLength(1);
    expect(html).not.toContain("Your projects, tickets and their notes");
    const switches = html.match(/<button[^>]*role="switch"[^>]*>/g)!;
    expect(switches.at(-1)).toMatch(/aria-checked="false"/);
    expect(switches.at(-1)).toMatch(/disabled/);
  });
});

describe("Projects in Settings", () => {
  const token = (areas: McpArea[]) => ({ id: "t1", name: "Laptop", prefix: "fern_abc", canWrite: false, areas, createdAt: at, lastUsedAt: null, expiresAt: null, revokedAt: null });
  const app = (areas: McpArea[]) => ({ id: "g1", clientName: "Claude Code", named: true, canWrite: false, areas, createdAt: at, approvedAt: at, via: ["this computer"], lastUsedAt: null });

  it("offers Projects for a new token", () => {
    expect(withData(qk.tokens("u1"), [], <McpTokens />)).toMatch(/role="switch"[^>]*aria-label="Projects"/);
  });

  it("names Projects only on the tokens and apps that have it", () => {
    for (const show of [
      (areas: McpArea[]) => withData(qk.tokens("u1"), [token(areas)], <McpTokens />),
      (areas: McpArea[]) => withData(qk.grants("u1"), [app(areas)], <McpApps />),
    ]) {
      expect(show([...OLD, "projects"])).toContain("Sleep, Money, Vault, Pages, Projects");
      const old = show(OLD);
      expect(old).toContain("Sleep, Money, Vault, Pages");
      expect(old).not.toContain("Pages, Projects"); // the hidden new-token form lists it on its own
    }
  });
});
