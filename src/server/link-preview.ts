import "server-only";
import { isIP } from "node:net";
import { z } from "zod";
import { clipTitle, readMinutes, replaceControls, urlKey, VAULT_LIMITS, youtubeId } from "@/lib/fern/vault";
import { isPublicAddress, safeFetch } from "./safe-fetch";

export class InvalidUrlError extends Error {
  constructor() { super("Invalid URL"); this.name = "InvalidUrlError"; }
}

export type LinkPreview = {
  kind: "VIDEO" | "ARTICLE";
  url: string;
  urlKey: string;
  title: string;
  sourceHost: string;
  imageUrl: string | null;
  lengthMins: number | null;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

// Every pattern below is linear on hostile input: tags stop at the next "<", attribute names
// only start after a non-name character, and block closers are searched at most once per kind.
const META_SCAN_BYTES = 256 * 1024;

function metaContent(html: string, key: string): string | null {
  for (const tag of html.match(/<meta\b[^<>]*>/gi) ?? []) {
    const attrs: Record<string, string> = {};
    for (const m of tag.matchAll(/(?<![a-z:_-])([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
    }
    if ((attrs.property ?? attrs.name ?? "").toLowerCase() === key && attrs.content?.trim()) return replaceControls(decode(attrs.content)).trim();
  }
  return null;
}

function titleText(html: string): string | null {
  const open = /<title\b[^<>]*>/i.exec(html);
  if (!open) return null;
  const close = /<\/title\s*>/gi;
  close.lastIndex = open.index + open[0].length;
  const end = close.exec(html);
  return end ? html.slice(open.index + open[0].length, end.index) : null;
}

/** Drops comments, raw-text elements and the first head in one forward pass; an unclosed block is left as text. */
function stripBlocks(html: string): string {
  const opener = /<!--|<(script|style|noscript|template|head)\b/gi;
  const unclosed = new Set<string>();
  const parts: string[] = [];
  let copied = 0;
  let headSeen = false;
  for (let m = opener.exec(html); m; m = opener.exec(html)) {
    const name = m[1]?.toLowerCase() ?? "!--";
    if (unclosed.has(name) || (name === "head" && headSeen)) continue;
    const closer = name === "!--" ? /-->/g : new RegExp(`</${name}\\s*>`, "gi");
    closer.lastIndex = m.index + m[0].length;
    const end = closer.exec(html);
    // No closer after this opener means none after any later opener of the same kind.
    if (!end) { unclosed.add(name); continue; }
    parts.push(html.slice(copied, m.index), " ");
    copied = closer.lastIndex;
    opener.lastIndex = copied;
    if (name === "head") headSeen = true;
  }
  parts.push(html.slice(copied));
  return parts.join("");
}

/** Hosts that only make sense inside a private network. */
function internalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (isIP(host)) return !isPublicAddress(host);
  return !host.includes(".") || /(^|\.)(localhost|local|internal)$/.test(host);
}

/** Keep only an absolute https URL without credentials on a public host, within the stored length limit. */
function safeImage(value: string | null | undefined, base?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== "https:" || url.username || url.password || url.href.length > VAULT_LIMITS.url) return null;
    if (internalHost(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function parseHtmlPreview(html: string, pageUrl: string): { title: string | null; siteName: string | null; imageUrl: string | null; words: number } {
  const head = html.slice(0, META_SCAN_BYTES);
  const titleTag = titleText(head);
  const title = metaContent(head, "og:title") ?? (titleTag ? replaceControls(decode(titleTag)).replace(/\s+/g, " ").trim() || null : null);
  const body = stripBlocks(html).replace(/<[^<>]*>/g, " ");
  const words = decode(body).split(/\s+/).filter(Boolean).length;
  return { title, siteName: metaContent(head, "og:site_name"), imageUrl: safeImage(metaContent(head, "og:image"), pageUrl), words };
}

const oembed = z.object({ title: z.string(), thumbnail_url: z.string().optional() });

function ytThumbnail(value: string | undefined): string | null {
  const image = safeImage(value);
  return image && new URL(image).hostname === "i.ytimg.com" ? image : null;
}

export async function previewLink(url: string, deps: { fetch?: typeof safeFetch } = {}): Promise<LinkPreview> {
  const key = urlKey(url);
  if (!key) throw new InvalidUrlError();
  const parsed = new URL(url);
  const host = parsed.hostname;
  const fetch = deps.fetch ?? safeFetch;
  const video = youtubeId(parsed) !== null;
  const base: LinkPreview = { kind: video ? "VIDEO" : "ARTICLE", url, urlKey: key, title: clipTitle(host), sourceHost: host, imageUrl: null, lengthMins: null };
  try {
    if (video) {
      const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
        { accept: ["application/json"], maxBytes: 1024 * 1024, deadlineMs: 5000, maxRedirects: 3 });
      const data = oembed.parse(JSON.parse(res.body));
      return { ...base, title: clipTitle(data.title) || base.title, imageUrl: ytThumbnail(data.thumbnail_url) };
    }
    const res = await fetch(url, { accept: ["text/html"], maxBytes: 1024 * 1024, deadlineMs: 5000, maxRedirects: 3 });
    const page = parseHtmlPreview(res.body, res.finalUrl);
    return { ...base, title: clipTitle(page.title ?? "") || base.title, imageUrl: page.imageUrl, lengthMins: page.words > 0 ? Math.min(readMinutes(page.words), VAULT_LIMITS.lengthMax) : null };
  } catch {
    return base;
  }
}
