"use server";

import { issueDesktopCode } from "@/server/desktop-auth";
import { requireUser } from "@/server/session";

export async function confirmDesktopSignIn(input: {
  expectedUserId: string;
  challenge: string;
  state: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const user = await requireUser();
  if (user.id !== input?.expectedUserId) {
    return { ok: false, error: "Your signed-in account changed. Reload this page and confirm again." };
  }
  const { challenge, state } = input;
  if (
    typeof challenge !== "string" || challenge.length !== 43 || /[^A-Za-z0-9_-]/.test(challenge) ||
    typeof state !== "string" || state.length < 16 || state.length > 128 || /[^A-Za-z0-9_-]/.test(state)
  ) {
    return { ok: false, error: "This sign-in link is invalid. Start again from the Fern desktop app." };
  }

  const code = await issueDesktopCode({ userId: user.id, challenge, state });
  return { ok: true, url: `fern://auth?${new URLSearchParams({ code, state })}` };
}
