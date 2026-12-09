import "server-only";
import { APIError } from "better-auth/api";
import { db } from "@/lib/db";
import { hashAddress, UNKNOWN_ADDRESS } from "@/server/feedback";

/**
 * Dynamic client registration is open to anyone (Claude Code has no Fern account), so Fern narrows it:
 * only callbacks MCP clients actually use, and a cap per address.
 *
 * Allowed callbacks: http on the exact loopback hosts (CLI tools such as Claude Code listen on a local port,
 * per RFC 8252 and the MCP authorization spec), and Claude's hosted connector callbacks. Everything else,
 * including other https hosts, non-loopback http, javascript:, data: and custom schemes, is refused.
 */
export const CLAUDE_CALLBACKS: readonly string[] = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const REGISTRATIONS_PER_HOUR = 30;
/** Across all addresses, so many addresses (IPv6 ranges, botnets) still cannot register without limit. */
export const TOTAL_REGISTRATIONS_PER_HOUR = 300;
const WINDOW_MS = 60 * 60 * 1000;

export function isAllowedRedirectUri(uri: string): boolean {
  if (CLAUDE_CALLBACKS.includes(uri)) return true;
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" || url.username || url.password || uri.includes("#")) return false;
  return LOOPBACK_HOSTS.has(url.hostname);
}

function assertRedirectUris(uris: unknown, required: boolean): void {
  if (uris === undefined && !required) return;
  if (!Array.isArray(uris) || uris.length === 0) {
    throw new APIError("BAD_REQUEST", { error: "invalid_redirect_uri", error_description: "redirect_uris is required" });
  }
  for (const uri of uris) {
    if (typeof uri !== "string" || !isAllowedRedirectUri(uri)) {
      throw new APIError("BAD_REQUEST", {
        error: "invalid_redirect_uri",
        error_description: "Only loopback (http://localhost, http://127.0.0.1) and Claude's own callbacks may register",
      });
    }
  }
}

/**
 * Records a registration from the address, or returns false (recording nothing) once the address made its hourly
 * allowance or all addresses together made theirs. Errors propagate, so a failure refuses the registration.
 */
export async function claimRegistration(ipHash: string, now: Date = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const claimed = await db.$transaction(async (tx) => {
    // Count and insert one at a time, so a burst can't all count the same rows and get in. The global lock is always
    // taken first and the per-address one second, so every transaction locks in the same order and none can deadlock.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"oauth-register:*"}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"oauth-register:" + ipHash}))`;
    const total = await tx.mcpClientRegistration.count({ where: { at: { gt: since } } });
    if (total >= TOTAL_REGISTRATIONS_PER_HOUR) return false;
    const recent = await tx.mcpClientRegistration.count({ where: { ipHash, at: { gt: since } } });
    if (recent >= REGISTRATIONS_PER_HOUR) return false;
    await tx.mcpClientRegistration.create({ data: { ipHash, at: now } });
    return true;
  });
  // Rows older than the window are never counted again; a failed sweep is retried by the next registration.
  await db.mcpClientRegistration.deleteMany({ where: { at: { lt: new Date(now.getTime() - WINDOW_MS) } } }).catch(() => {});
  return claimed;
}

function addressOf(headers: Headers | undefined): string {
  return headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || headers?.get("x-real-ip")?.trim() || UNKNOWN_ADDRESS;
}

/**
 * Runs before every Better Auth endpoint (see `hooks.before` in auth.ts) and acts only on the ones that
 * create or change an OAuth client. Throws the OAuth error the client gets back.
 */
export async function guardClientRegistration(ctx: { path: string; body?: unknown; headers?: Headers }): Promise<void> {
  const body = (ctx.body ?? {}) as { redirect_uris?: unknown; update?: { redirect_uris?: unknown } };
  if (ctx.path === "/oauth2/register") {
    // Checked first: a registration refused for its redirect address must not use up a slot of the budget.
    assertRedirectUris(body.redirect_uris, true);
    const address = addressOf(ctx.headers);
    // Visitors with no known address share one allowance, so a missing header never switches the limit off.
    if (!(await claimRegistration(address === UNKNOWN_ADDRESS ? UNKNOWN_ADDRESS : hashAddress(address)))) {
      throw new APIError(
        "TOO_MANY_REQUESTS",
        { error: "too_many_requests", error_description: "Too many client registrations. Try again later." },
        { "Retry-After": String(WINDOW_MS / 1000) },
      );
    }
  } else if (ctx.path === "/oauth2/create-client") {
    assertRedirectUris(body.redirect_uris, false);
  } else if (ctx.path === "/oauth2/update-client") {
    assertRedirectUris(body.update?.redirect_uris, false);
  }
}
