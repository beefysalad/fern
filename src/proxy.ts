import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirect only: it checks that a session cookie exists, not that it is valid.
 * Real authorization happens in requireUser() wherever data is read or written.
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/auth", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/today/:path*", "/inbox/:path*", "/tasks/:path*", "/calendar/:path*", "/habits/:path*", "/money/:path*"],
};
