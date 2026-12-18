import { fetchDesktopRelease } from "@/lib/fern/desktop-release";

const RELEASES = "https://github.com/beefysalad/fern/releases";

/** Sends the visitor to the newest desktop installer; falls back to the download page, or GitHub if it cannot be reached. */
export async function GET() {
  const result = await fetchDesktopRelease();
  const location = result.status === "ok" ? result.release.windows : result.status === "empty" ? "/download" : RELEASES;
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}
