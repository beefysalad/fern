/** For the desktop handoff routes: refuse a request whose Origin header names another site. A missing Origin is fine (same-site cookies already block cross-site posts). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin === null || origin === new URL(request.url).origin;
}
