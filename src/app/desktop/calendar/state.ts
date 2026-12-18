import { peekCalendarIntent } from "@/server/desktop-auth";

/** What the browser page shows. `mismatch` carries only the browser's own account: the app's account is never named or looked up. */
export type IntentView = { kind: "invalid" } | { kind: "mismatch"; email: string } | { kind: "ready"; email: string };

export const INTENT_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;

/** Reads the intent without spending it: loading or prefetching this page must never start or use up anything. */
export async function viewFor(intent: string | undefined, user: { id: string; email: string }): Promise<IntentView> {
  if (typeof intent !== "string" || !INTENT_SHAPE.test(intent)) return { kind: "invalid" };
  const found = await peekCalendarIntent(intent);
  if (!found) return { kind: "invalid" };
  return found.userId === user.id ? { kind: "ready", email: user.email } : { kind: "mismatch", email: user.email };
}
