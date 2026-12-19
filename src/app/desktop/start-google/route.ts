// The Fern desktop app intercepts this path before it loads. Anywhere else it does nothing and goes home.
export function GET() {
  return new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store" } });
}
