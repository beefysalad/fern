import { db } from "@/lib/db";
import type { OnboardingInput } from "@/lib/fern/onboarding";

/**
 * Saves the first-run answers and the person's chosen name in one transaction.
 * `onboardedAt` is set once and never moved, so completing twice is harmless.
 * Rejects (and changes nothing) when the user has no preference row.
 */
export async function completeOnboarding(userId: string, input: OnboardingInput): Promise<void> {
  await db.$transaction(async (tx) => {
    const pref = await tx.preference.findUniqueOrThrow({ where: { userId }, select: { onboardedAt: true } });
    await tx.user.update({ where: { id: userId }, data: { name: input.name } });
    await tx.preference.update({
      where: { userId },
      data: {
        accent: input.accent,
        avatar: input.avatar,
        comingFrom: input.comingFrom,
        useFor: input.useFor,
        onboardedAt: pref.onboardedAt ?? new Date(),
      },
    });
  });
}
