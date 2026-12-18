import type { BetterAuthPlugin } from "better-auth";
import { APIError, NO_STORE_HEADERS, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { redeemDesktopCode } from "@/server/desktop-auth";

/** The one answer for every failure, so a caller cannot tell a wrong verifier from an expired or reused code. */
const INVALID = { error: "invalid" } as const;

/** Reads `{ code, state, verifier }` as three non-empty strings, or null. */
function readExchange(body: unknown): { code: string; state: string; verifier: string } | null {
  if (!body || typeof body !== "object") return null;
  const { code, state, verifier } = body as Record<string, unknown>;
  if (typeof code !== "string" || typeof state !== "string" || typeof verifier !== "string") return null;
  if (!code || !state || !verifier) return null;
  return { code, state, verifier };
}

/**
 * Lets the Fern desktop app trade a one-time code for its own session.
 * It is a plugin endpoint (not a plain route) so the session is created and its cookie signed by better-auth itself.
 * The generic one-time-token plugin is deliberately not used: it would hand the app the browser's own session.
 */
export const desktopExchange = () =>
  ({
    id: "desktop-exchange",
    endpoints: {
      desktopExchange: createAuthEndpoint("/desktop/exchange", { method: "POST" }, async (ctx) => {
        // Thrown, not returned with ctx.json: this version's ctx.json ignores the status and headers it is given.
        const fail = () => new APIError("BAD_REQUEST", INVALID, NO_STORE_HEADERS);
        const input = readExchange(ctx.body);
        if (!input) throw fail();

        const redeemed = await redeemDesktopCode(input);
        if (!redeemed) throw fail();

        const user = await ctx.context.internalAdapter.findUserById(redeemed.userId);
        if (!user) throw fail();
        const session = await ctx.context.internalAdapter.createSession(user.id);
        if (!session) throw fail();

        await setSessionCookie(ctx, { session, user });
        for (const [name, value] of Object.entries(NO_STORE_HEADERS)) ctx.setHeader(name, value);
        return ctx.json({ ok: true });
      }),
    },
  }) satisfies BetterAuthPlugin;
