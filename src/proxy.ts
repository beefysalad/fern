import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirects only: they check that a session cookie exists, not that it is valid.
 * Real authorization happens in requireUser() wherever data is read or written.
 *
 * - App pages without a session cookie go to /auth?next=<the page>, so signing in returns there.
 * - The public marketing pages (/ and /about) with a session cookie go straight to /today,
 *   so signed-in people never see them.
 */
const PUBLIC_ONLY = new Set(["/", "/about"]);

export function proxy(request: NextRequest) {
  const hasSession = Boolean(getSessionCookie(request));

  if (PUBLIC_ONLY.has(request.nextUrl.pathname)) {
    return hasSession ? NextResponse.redirect(new URL("/today", request.url)) : NextResponse.next();
  }

  if (hasSession) return NextResponse.next();
  // Remember where they were going, so signing in lands back there (checked again by safeNext on the way out).
  const to = new URL("/auth", request.url);
  const wanted = request.nextUrl.pathname + request.nextUrl.search;
  if (wanted !== "/today") to.searchParams.set("next", wanted);
  return NextResponse.redirect(to);
}

export const config = {
  matcher: ["/", "/about", "/today/:path*", "/virtual-home/:path*", "/pages/:path*", "/briefings/:path*", "/vault/:path*", "/passwords/:path*", "/tasks/:path*", "/projects/:path*", "/calendar/:path*", "/flow/:path*", "/habits/:path*", "/sleep/:path*", "/money/:path*", "/settings/:path*", "/welcome/:path*", "/oauth/:path*", "/desktop/confirm", "/desktop/calendar"],
};
