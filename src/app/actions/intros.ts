"use server";

import { parseIntroPage } from "@/lib/fern/intros";
import { markIntroSeen, resetIntros } from "@/server/preferences";
import { requireUser } from "@/server/session";

/** Records that the signed-in user is done with one page's intro. The page key is checked against a fixed allowlist. */
export async function markIntroSeenAction(page: string): Promise<void> {
  const user = await requireUser();
  await markIntroSeen(user.id, parseIntroPage(page));
}

/** Shows every page's intro again. */
export async function resetIntrosAction(): Promise<void> {
  const user = await requireUser();
  await resetIntros(user.id);
}
