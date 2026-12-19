import { auth } from "@/lib/auth";
import { DESKTOP_CALENDAR_CALLBACK, DESKTOP_CALENDAR_ERROR_CALLBACK } from "@/lib/fern/calendar-desktop";
import { GOOGLE_CALENDAR_SCOPE } from "@/lib/fern/calendar-sync/constants";
import { isSameOrigin } from "@/lib/fern/desktop-request";
import { consumeCalendarIntent } from "@/server/desktop-auth";

const NO_STORE = { "Cache-Control": "no-store" };
const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: NO_STORE });

/**
 * Continue, pressed in the browser. In this one request: read who is signed in, spend the intent only if it was minted for that
 * person, and start Google's link flow for that same person. Nothing the caller sends names an account, so there is no gap
 * in which another tab could switch accounts between the check and the link.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return refuse(403, "forbidden");
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return refuse(401, "unauthorized");

  const body: unknown = await request.json().catch(() => null);
  const intent = body && typeof body === "object" ? (body as Record<string, unknown>).intent : undefined;
  if (typeof intent !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(intent)) return refuse(400, "invalid");
  if (!(await consumeCalendarIntent(intent, session.user.id))) return refuse(400, "invalid");

  const linked = await auth.api.linkSocialAccount({
    body: {
      provider: "google",
      scopes: [GOOGLE_CALENDAR_SCOPE],
      additionalParams: { access_type: "offline", prompt: "consent" },
      callbackURL: DESKTOP_CALENDAR_CALLBACK,
      errorCallbackURL: DESKTOP_CALENDAR_ERROR_CALLBACK,
    },
    headers: request.headers,
    asResponse: true,
  });
  if (!linked.ok) return refuse(400, "failed");
  const { url } = (await linked.json()) as { url?: string };
  if (!url) return refuse(400, "failed");

  // The OAuth state cookie Better Auth set must reach the browser, or Google's return would be rejected.
  const response = Response.json({ url }, { headers: NO_STORE });
  for (const cookie of linked.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
  return response;
}
