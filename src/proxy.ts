import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirects only: they check that a session cookie exists, not that it is valid.
 * Real authorization happens in requireUser() wherever data is read or written.
 *
 * - App pages without a session cookie go to /auth.
 * - The landing page with a session cookie goes straight to /today, so signed-in people never see it.
 */
export function proxy(request: NextRequest) {
  const hasSession = Boolean(getSessionCookie(request));

  if (request.nextUrl.pathname === "/") {
    return hasSession ? NextResponse.redirect(new URL("/today", request.url)) : NextResponse.next();
  }

  return hasSession ? NextResponse.next() : NextResponse.redirect(new URL("/auth", request.url));
}

export const config = {
  matcher: ["/", "/today/:path*", "/inbox/:path*", "/tasks/:path*", "/calendar/:path*", "/habits/:path*", "/money/:path*"],
};
