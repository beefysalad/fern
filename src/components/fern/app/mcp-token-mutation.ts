import type { MutationOptions } from "@tanstack/react-query";

/**
 * Options for the "create token" mutation. The result holds the plain token, so it must not
 * linger in the mutation cache: gcTime 0 drops it as soon as nothing observes it (the component
 * also calls reset() right after copying the token into its own state).
 */
export function createTokenMutationOptions<TVars>(
  mutationFn: (vars: TVars) => Promise<{ id: string; token: string }>,
): MutationOptions<{ id: string; token: string }, Error, TVars> {
  return { mutationFn, gcTime: 0 };
}
