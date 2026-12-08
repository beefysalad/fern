import { createHash, randomBytes } from "node:crypto";

export const MCP_AREAS = ["sleep", "money", "vault", "pages"] as const;
export type McpArea = (typeof MCP_AREAS)[number];

export const TOKEN_PREFIX = "fern_";
/** Choices for how long a token lasts, in days; null never expires. */
export const EXPIRY_DAYS = [30, 90, null] as const;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A fresh token (shown once), its stored hash, and the first characters for the list. */
export function newToken(): { token: string; hash: string; prefix: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), prefix: token.slice(0, 8) };
}
