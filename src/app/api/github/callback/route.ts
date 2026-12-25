import { cookies } from "next/headers";
import { finishConnect, hasInstallation, installUrl, placeOf, readNote, STATE_COOKIE, stateCookie } from "@/server/github";
import { getSessionUser } from "@/server/session";

const SETTINGS = placeOf("settings");
/** Always to this copy of Fern or to GitHub, never to an address from the request. */
const go = (to: string) =>
  new Response(null, { status: 302, headers: { Location: new URL(to, process.env.BETTER_AUTH_URL).toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
const withFlag = (place: string, flag: "connected" | "cancelled" | "failed") => go(`${place}${place.includes("?") ? "&" : "?"}github=${flag}`);

/** GitHub sends the person back here after they said yes or no. */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const jar = await cookies();
  const sealed = jar.get(STATE_COOKIE)?.value;
  // One try each: what is left could otherwise be used again.
  jar.set(STATE_COOKIE, "", stateCookie(0));

  const user = await getSessionUser();
  if (!user) return go(`/auth?next=${encodeURIComponent(SETTINGS)}`);
  const note = await readNote(user.id, sealed, params.get("state"));
  if (!note) return withFlag(SETTINGS, "failed");
  const place = placeOf(note.to);
  const code = params.get("code");
  if (!code) return withFlag(place, params.get("error") === "access_denied" ? "cancelled" : "failed");
  try {
    await finishConnect(user.id, code, note.verifier);
  } catch (error) {
    console.error("[github] connecting failed:", error instanceof Error ? error.name : "unknown");
    return withFlag(place, "failed");
  }
  // Not knowing is no reason to stop: the import page has a link to choose repositories as well.
  const ready = await hasInstallation(user.id).catch(() => true);
  return ready ? withFlag(place, "connected") : go(installUrl());
}
