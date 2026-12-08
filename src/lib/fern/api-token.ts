import { createHash, randomBytes } from "node:crypto";

export { MCP_AREAS, EXPIRY_DAYS, type McpArea } from "./api-token-shape";

export const TOKEN_PREFIX = "fern_";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A fresh token (shown once), its stored hash, and the first characters for the list. */
export function newToken(): { token: string; hash: string; prefix: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), prefix: token.slice(0, 8) };
}
