import { auth } from "@/lib/auth";
import { isSameOrigin } from "@/lib/fern/desktop-request";
import { issueCalendarIntent } from "@/server/desktop-auth";

const NO_STORE = { "Cache-Control": "no-store" };

/** The desktop app asks for a single-use intent, bound to the account it is signed in as, before it hands calendar connecting to the browser. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403, headers: NO_STORE });
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  return Response.json({ intent: await issueCalendarIntent(session.user.id) }, { headers: NO_STORE });
}
