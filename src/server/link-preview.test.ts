import { describe, expect, it, vi } from "vitest";
import { InvalidUrlError, parseHtmlPreview, previewLink } from "./link-preview";
import { UnsafeUrlError, type safeFetch } from "./safe-fetch";

type Fetch = typeof safeFetch;
const page = "https://example.com/post/1";
const stub = (body: string, finalUrl = page) => vi.fn<Fetch>(async () => ({ finalUrl, contentType: "text/html", body }));
const og = (image: string) => `<meta property="og:image" content="${image}">`;
const image = (html: string) => parseHtmlPreview(html, page).imageUrl;

describe("parseHtmlPreview", () => {
  it("prefers og:title, then <title>, decoding entities", () => {
    expect(parseHtmlPreview(`<title>Plain</title><meta property="og:title" content="Fish &amp; Chips">`, page).title).toBe("Fish & Chips");
    expect(parseHtmlPreview(`<title> Plain\n Title </title>`, page).title).toBe("Plain Title");
    expect(parseHtmlPreview(`<p>x</p>`, page).title).toBeNull();
  });
  it("replaces NUL and other control characters in the title and site name", () => {
    expect(parseHtmlPreview(`<title>Hello\u0000world</title>`, page).title).toBe("Hello\uFFFDworld");
    expect(parseHtmlPreview(`<title>a&#1;b</title>`, page).title).toBe("a\uFFFDb");
    expect(parseHtmlPreview(`<meta property="og:site_name" content="Bl\u0000og">`, page).siteName).toBe("Bl\uFFFDog");
  });
  it("reads og:site_name", () => {
    expect(parseHtmlPreview(`<meta property="og:site_name" content="Blog">`, page).siteName).toBe("Blog");
  });
  it("resolves a relative og:image against the page URL", () => {
    expect(image(og("/img.png"))).toBe("https://example.com/img.png");
    expect(image(og("pics/a.png"))).toBe("https://example.com/post/pics/a.png");
  });
  it("keeps an absolute https image", () => {
    expect(image(og("https://cdn.example.net/i.png?a=1&amp;b=2"))).toBe("https://cdn.example.net/i.png?a=1&b=2");
  });
  it("drops http, data, javascript and credentialed images", () => {
    expect(image(og("http://x/i.png"))).toBeNull();
    expect(image(og("data:image/png;base64,AAAA"))).toBeNull();
    expect(image(og("javascript:alert(1)"))).toBeNull();
    expect(image(og("https://user:pw@cdn.example.net/i.png"))).toBeNull();
    expect(image(og("//cdn.example.net/i.png"))).toBe("https://cdn.example.net/i.png");
  });
  it("drops an image over 2000 characters and keeps one at the limit", () => {
    const at = "https://e.co/" + "a".repeat(2000 - "https://e.co/".length);
    expect(at.length).toBe(2000);
    expect(image(og(at))).toBe(at);
    expect(image(og(at + "a"))).toBeNull();
  });
  it("accepts single-quoted and reversed attributes", () => {
    expect(image(`<meta content='/q.png' property='og:image'>`)).toBe("https://example.com/q.png");
  });
  it("excludes scripts, styles, head and tags from the word count", () => {
    const html = `<head><title>one two three</title></head><script>var a = "x y z w";</script><style>p { a: b }</style><body><p>alpha <b>beta</b> gamma</p></body>`;
    expect(parseHtmlPreview(html, page).words).toBe(3);
  });
  it("excludes comments and uppercase raw-text blocks from the word count", () => {
    const html = `<!-- one two --><SCRIPT type="x">a b</SCRIPT ><noscript>c</noscript><template><p>d</p></template><p>alpha beta</p>`;
    expect(parseHtmlPreview(html, page).words).toBe(2);
  });
  it("refuses an og:image on an internal or non-public host", () => {
    for (const bad of [
      "http://cdn.example.net/i.png", "data:image/png;base64,AAAA", "javascript:alert(1)",
      "https://192.168.1.1/x", "https://localhost/x", "https://10.0.0.1/x", "https://[::1]/x",
      "https://127.0.0.1/x", "https://0x7f.1/x", "https://localhost./x", "https://app.localhost/x",
      "https://printer.local/x", "https://db.internal/x", "https://intranet/x", "https://[fd00::1]/x",
    ]) expect(image(og(bad)), bad).toBeNull();
    expect(image(og("https://8.8.8.8/x"))).toBe("https://8.8.8.8/x");
  });
});

describe("parseHtmlPreview on hostile input", () => {
  const MB = 1024 * 1024;
  it.each([["<"], ["<!--"], ["<meta "], ["<script"], ["<title"], ["<head"], ["<meta a"], ["&a"]])("parses 1 MB of %j quickly", (unit) => {
    const html = unit.repeat(Math.ceil(MB / unit.length));
    const started = performance.now();
    parseHtmlPreview(html, page);
    expect(performance.now() - started).toBeLessThan(500);
  });
  it("parses one huge meta tag of attribute-like text quickly", () => {
    const started = performance.now();
    parseHtmlPreview(`<meta ${"a".repeat(MB)}`, page);
    parseHtmlPreview(`<meta ${"a".repeat(MB)}>`, page);
    expect(performance.now() - started).toBeLessThan(500);
  });
  it("still reads a normal page after a large body", () => {
    const words = Array(5000).fill("word").join(" ");
    const html = `<html><head><title>Normal</title>${og("/i.png")}</head><body><!-- c --><script>x y</script><p>${words}</p></body></html>`;
    expect(parseHtmlPreview(html, page)).toEqual({ title: "Normal", siteName: null, imageUrl: "https://example.com/i.png", words: 5000 });
  });
});

describe("previewLink", () => {
  it("builds an article preview with read time", async () => {
    const words = Array(460).fill("w").join(" ");
    const html = `<head><title>T</title>${og("/i.png")}</head><body>${words}</body>`;
    const fetch = stub(html);
    const p = await previewLink(page, { fetch });
    expect(p).toEqual({ kind: "ARTICLE", url: page, urlKey: "example.com/post/1", title: "T", sourceHost: "example.com", imageUrl: "https://example.com/i.png", lengthMins: 2 });
    expect(fetch.mock.calls[0][1]).toMatchObject({ accept: ["text/html"], maxBytes: 1048576, deadlineMs: 5000, maxRedirects: 3 });
  });
  it("resolves a relative image against the final URL after redirects", async () => {
    const p = await previewLink(page, { fetch: stub(og("/i.png"), "https://other.example.org/x") });
    expect(p.imageUrl).toBe("https://other.example.org/i.png");
  });
  it("uses the host when the page has no title or text", async () => {
    const p = await previewLink(page, { fetch: stub("") });
    expect(p).toMatchObject({ title: "example.com", imageUrl: null, lengthMins: null });
  });
  it("a fetched title with NUL comes back with U+FFFD in its place", async () => {
    const p = await previewLink(page, { fetch: stub("<title>Hello\u0000world</title>") });
    expect(p.title).toBe("Hello\uFFFDworld");
  });
  it("refuses an invalid URL with InvalidUrlError", async () => {
    await expect(previewLink("not a url", { fetch: stub("") })).rejects.toBeInstanceOf(InvalidUrlError);
  });
  it("caps a host-name fallback title at 200 characters", async () => {
    const host = Array(4).fill("a".repeat(60)).join(".") + ".com";
    const p = await previewLink(`https://${host}/x`, { fetch: stub("") });
    expect(host.length).toBeGreaterThan(200);
    expect(p.title).toHaveLength(200);
    expect(p.sourceHost).toBe(host);
  });
  it("caps the title at 200 characters", async () => {
    const p = await previewLink(page, { fetch: stub(`<title>${"a".repeat(300)}</title>`) });
    expect(p.title).toHaveLength(200);
  });

  const yt = (thumb: string) => vi.fn<Fetch>(async () => ({ finalUrl: "x", contentType: "application/json", body: JSON.stringify({ title: "Vid", thumbnail_url: thumb }) }));
  it("uses the fixed oEmbed endpoint for a YouTube watch URL", async () => {
    const fetch = yt("https://i.ytimg.com/vi/abc/hq.jpg");
    const p = await previewLink("https://www.youtube.com/watch?v=abc&utm_source=x", { fetch });
    expect(p).toMatchObject({ kind: "VIDEO", title: "Vid", imageUrl: "https://i.ytimg.com/vi/abc/hq.jpg", urlKey: "youtube.com/watch?v=abc", lengthMins: null });
    expect(fetch.mock.calls[0][0]).toBe(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent("https://www.youtube.com/watch?v=abc&utm_source=x")}`);
    expect(fetch.mock.calls[0][1]).toMatchObject({ accept: ["application/json"] });
  });
  it("rejects a YouTube thumbnail on another host, non-https, or lookalike", async () => {
    for (const thumb of ["https://evil.example/i.jpg", "http://i.ytimg.com/i.jpg", "https://i.ytimg.com.evil.test/i.jpg", "https://x.i.ytimg.com/i.jpg", "https://u:p@i.ytimg.com/i.jpg"]) {
      const p = await previewLink("https://youtu.be/abc", { fetch: yt(thumb) });
      expect(p).toMatchObject({ kind: "VIDEO", title: "Vid", imageUrl: null });
    }
  });
  it("falls back to the host when oEmbed returns malformed data", async () => {
    const fetch = vi.fn<Fetch>(async () => ({ finalUrl: "x", contentType: "application/json", body: `{"nope":1}` }));
    expect(await previewLink("https://youtu.be/abc", { fetch })).toMatchObject({ kind: "VIDEO", title: "youtu.be", imageUrl: null });
  });
  it.each(["https://youtube.com.attacker.test/watch?v=x", "https://evilyoutube.com/watch?v=x"])("treats %s as an ordinary article", async (url) => {
    const fetch = stub("<title>Hi</title>");
    const p = await previewLink(url, { fetch });
    expect(p.kind).toBe("ARTICLE");
    expect(fetch.mock.calls).toHaveLength(1);
    expect(fetch.mock.calls[0][0]).toBe(url);
    expect(fetch.mock.calls[0][1].accept).toEqual(["text/html"]);
  });
  it("falls back to the host with no image when the fetch is refused", async () => {
    const fetch = vi.fn<Fetch>(async () => { throw new UnsafeUrlError(); });
    expect(await previewLink(page, { fetch })).toEqual({ kind: "ARTICLE", url: page, urlKey: "example.com/post/1", title: "example.com", sourceHost: "example.com", imageUrl: null, lengthMins: null });
  });
  it("never throws on unexpected fetch errors", async () => {
    const fetch = vi.fn<Fetch>(async () => { throw new TypeError("boom"); });
    await expect(previewLink(page, { fetch })).resolves.toMatchObject({ title: "example.com", imageUrl: null });
  });
});
