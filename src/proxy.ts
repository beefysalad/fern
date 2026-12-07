import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirects only: they check that a session cookie exists, not that it is valid.
 * Real authorization happens in requireUser() wherever data is read or written.
 *
 * - App pages without a session cookie go to /auth.
 * - The public marketing pages (/ and /about) with a session cookie go straight to /today,
 *   so signed-in people never see them.
 */
const PUBLIC_ONLY = new Set(["/", "/about"]);

export function proxy(request: NextRequest) {
  const hasSession = Boolean(getSessionCookie(request));

  if (PUBLIC_ONLY.has(request.nextUrl.pathname)) {
    return hasSession ? NextResponse.redirect(new URL("/today", request.url)) : NextResponse.next();
  }

  return hasSession ? NextResponse.next() : NextResponse.redirect(new URL("/auth", request.url));
}

export const config = {
  matcher: ["/", "/about", "/today/:path*", "/inbox/:path*", "/pages/:path*", "/tasks/:path*", "/calendar/:path*", "/habits/:path*", "/money/:path*", "/welcome/:path*"],
};
