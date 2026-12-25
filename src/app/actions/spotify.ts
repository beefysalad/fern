"use server";

import { cookies } from "next/headers";
import { answer, type Rejected } from "@/server/action-reply";
import { requireUser } from "@/server/session";
import { beginConnect, disconnectSpotify, STATE_COOKIE, stateCookie } from "@/server/spotify";

/** The address on Spotify to go to. This browser keeps a sealed note until the person is back. */
export async function startSpotify(): Promise<{ ok: true; url: string } | Rejected> {
  const user = await requireUser();
  return answer(async () => {
    const { url, note, maxAge } = await beginConnect(user);
    (await cookies()).set(STATE_COOKIE, note, stateCookie(maxAge));
    return { ok: true, url };
  });
}

export async function endSpotify(): Promise<{ ok: true } | Rejected> {
  const user = await requireUser();
  return answer(async () => {
    await disconnectSpotify(user.id);
    return { ok: true };
  });
}
