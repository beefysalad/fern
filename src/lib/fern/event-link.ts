export const MAX_EVENT_URL = 2000;

/**
 * Validates an event's optional link. Returns the cleaned link, or null when there is none.
 * Only http and https links are allowed; a link typed without a scheme gets https://.
 * Throws on anything else (javascript:, data:, file:, ...), so a stored link is always safe to open.
 */
export function parseEventUrl(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  if (text.length > MAX_EVENT_URL) throw new Error("Link is too long");
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error("Invalid link");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https links are allowed");
  if (url.href.length > MAX_EVENT_URL) throw new Error("Link is too long");
  return url.href;
}
