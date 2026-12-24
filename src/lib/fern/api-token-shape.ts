/** Browser-safe constants for API tokens (the token helpers in api-token.ts need node:crypto). */
export const MCP_AREAS = ["sleep", "money", "vault", "pages", "projects"] as const;
export type McpArea = (typeof MCP_AREAS)[number];
/** Choices for how long a token lasts, in days; null never expires. */
export const EXPIRY_DAYS = [30, 90, null] as const;
/** What the new-token form starts with: the safer choices, so a token is narrow unless the user widens it. */
export const TOKEN_FORM_DEFAULTS = { readOnly: true, expiry: "30" } as const;
