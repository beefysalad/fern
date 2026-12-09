/**
 * Where to go after signing in, from a `next` query value. Only a path on this site is allowed, so the
 * sign-in page can never be used to send someone to another site (open redirect). Anything else gives `fallback`.
 * Long enough for the OAuth consent page's signed request (about 1 KB); much longer is refused.
 */
export function safeNext(raw: string | null | undefined, fallback = "/today"): string {
  if (!raw || raw.length > 4096) return fallback;
  // One leading slash, then not a second slash or backslash (protocol-relative "//evil" and "/\evil" leave the site).
  if (!/^\/(?![/\\])/.test(raw)) return fallback;
  if (/[\u0000-\u001f\\]/.test(raw)) return fallback;
  try {
    const url = new URL(raw, "https://fern.invalid");
    if (url.origin !== "https://fern.invalid") return fallback;
    // Back to sign-in would loop.
    if (url.pathname === "/auth" || url.pathname.startsWith("/auth/")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
