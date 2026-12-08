/** Browser-safe constants for API tokens (the token helpers in api-token.ts need node:crypto). */
export const MCP_AREAS = ["sleep", "money", "vault", "pages"] as const;
export type McpArea = (typeof MCP_AREAS)[number];
/** Choices for how long a token lasts, in days; null never expires. */
export const EXPIRY_DAYS = [30, 90, null] as const;
