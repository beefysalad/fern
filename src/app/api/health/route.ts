/** A tiny, cookie-free answer the desktop app uses to tell whether Fern is reachable before it opens a window. */
export async function GET() {
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
