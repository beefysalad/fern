import { cookies } from "next/headers";
import { getSessionUser } from "@/server/session";
import { finishConnect, localReturn, readNote, STATE_COOKIE, stateCookie } from "@/server/spotify";

const PAGE = "/virtual-home";
/** Always to this copy of Fern, never to an address from the request. */
const go = (to: string) =>
  new Response(null, { status: 302, headers: { Location: new URL(to, process.env.BETTER_AUTH_URL).toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
const withFlag = (flag: "connected" | "cancelled" | "failed") => go(`${PAGE}?spotify=${flag}`);

/** Spotify sends the person back here after they said yes or no. It comes before Better Auth's own callback, and never signs anyone in. */
export async function GET(request: Request): Promise<Response> {
  const onward = localReturn(request);
  if (onward) return go(onward);
  const params = new URL(request.url).searchParams;
  const jar = await cookies();
  const sealed = jar.get(STATE_COOKIE)?.value;
  // One try each: what is left could otherwise be used again.
  jar.set(STATE_COOKIE, "", stateCookie(0));

  const user = await getSessionUser();
  if (!user) return go(`/auth?next=${encodeURIComponent(PAGE)}`);
  const verifier = await readNote(user.id, sealed, params.get("state"));
  if (!verifier) return withFlag("failed");
  const code = params.get("code");
  if (!code) return withFlag(params.get("error") === "access_denied" ? "cancelled" : "failed");
  try {
    await finishConnect(user, code, verifier);
  } catch (error) {
    console.error("[spotify] connecting failed:", error instanceof Error ? error.name : "unknown");
    return withFlag("failed");
  }
  return withFlag("connected");
}
