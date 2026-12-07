import { z } from "zod";
import { readMinutes, urlKey, VAULT_LIMITS, youtubeId } from "@/lib/fern/vault";
import { safeFetch } from "./safe-fetch";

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

function metaContent(html: string, key: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs: Record<string, string> = {};
    for (const m of tag.matchAll(/([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
    }
    if ((attrs.property ?? attrs.name ?? "").toLowerCase() === key && attrs.content?.trim()) return decode(attrs.content).trim();
  }
  return null;
}

/** Keep only an absolute https URL without credentials, within the stored length limit. */
function safeImage(value: string | null | undefined, base?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== "https:" || url.username || url.password || url.href.length > VAULT_LIMITS.url) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function parseHtmlPreview(html: string, pageUrl: string): { title: string | null; siteName: string | null; imageUrl: string | null; words: number } {
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const title = metaContent(html, "og:title") ?? (titleTag ? decode(titleTag).replace(/\s+/g, " ").trim() || null : null);
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<head\b[\s\S]*?<\/head\s*>/i, " ")
    .replace(/<[^>]*>/g, " ");
  const words = decode(body).split(/\s+/).filter(Boolean).length;
  return { title, siteName: metaContent(html, "og:site_name"), imageUrl: safeImage(metaContent(html, "og:image"), pageUrl), words };
}

const oembed = z.object({ title: z.string(), thumbnail_url: z.string().optional() });

function ytThumbnail(value: string | undefined): string | null {
  const image = safeImage(value);
  return image && new URL(image).hostname === "i.ytimg.com" ? image : null;
}

const clip = (title: string) => title.replace(/\s+/g, " ").trim().slice(0, VAULT_LIMITS.title);

export async function previewLink(url: string, deps: { fetch?: typeof safeFetch } = {}): Promise<LinkPreview> {
  const key = urlKey(url);
  if (!key) throw new Error("Invalid URL");
  const parsed = new URL(url);
  const host = parsed.hostname;
  const fetch = deps.fetch ?? safeFetch;
  const video = youtubeId(parsed) !== null;
  const base: LinkPreview = { kind: video ? "VIDEO" : "ARTICLE", url, urlKey: key, title: host, sourceHost: host, imageUrl: null, lengthMins: null };
  try {
    if (video) {
      const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
        { accept: ["application/json"], maxBytes: 1024 * 1024, deadlineMs: 5000, maxRedirects: 3 });
      const data = oembed.parse(JSON.parse(res.body));
      return { ...base, title: clip(data.title) || host, imageUrl: ytThumbnail(data.thumbnail_url) };
    }
    const res = await fetch(url, { accept: ["text/html"], maxBytes: 1024 * 1024, deadlineMs: 5000, maxRedirects: 3 });
    const page = parseHtmlPreview(res.body, res.finalUrl);
    return { ...base, title: clip(page.title ?? "") || host, imageUrl: page.imageUrl, lengthMins: page.words > 0 ? Math.min(readMinutes(page.words), VAULT_LIMITS.lengthMax) : null };
  } catch {
    return base;
  }
}
