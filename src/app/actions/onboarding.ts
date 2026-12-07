"use server";

import { parseOnboarding } from "@/lib/fern/onboarding";
import { completeOnboarding } from "@/server/onboarding";
import { requireUser } from "@/server/session";

/** Saves the first-run answers for the signed-in user. Input is validated against fixed allowlists. */
export async function finishOnboarding(raw: unknown): Promise<void> {
  const user = await requireUser();
  await completeOnboarding(user.id, parseOnboarding(raw));
}
