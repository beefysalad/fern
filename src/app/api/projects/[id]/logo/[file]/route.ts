import { RefusedError } from "@/lib/fern/refused";
import { readLogo } from "@/server/project-logo";
import { getSessionUser, unauthorized } from "@/server/session";

const without = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** A project's logo, for its owner only. A new logo has a new address, so a copy can be kept for a day. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; file: string }> }): Promise<Response> {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id, file } = await params;
  try {
    const logo = await readLogo(user.id, id, file);
    if (!logo) return without(404);
    return new Response(logo.body, { headers: { "Content-Type": logo.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400" } });
  } catch (error) {
    // Storage is down, which it has already logged.
    if (error instanceof RefusedError) return without(503);
    throw error;
  }
}
