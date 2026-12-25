import { getSessionUser, unauthorized } from "@/server/session";
import { listeningNow } from "@/server/spotify";

/** What the signed-in person is listening to. A route and not an action: actions wait for each other, and Spotify can be slow. */
export async function GET(): Promise<Response> {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  return Response.json(await listeningNow(user), { headers: { "Cache-Control": "no-store" } });
}
