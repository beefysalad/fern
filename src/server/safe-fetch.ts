import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, request } from "undici";

export class UnsafeUrlError extends Error {
  constructor() { super("Could not fetch URL"); this.name = "UnsafeUrlError"; }
}

// Conservative special-use policy, based on IANA's IPv4/IPv6 registries:
// https://www.iana.org/assignments/iana-ipv4-special-registry/
// https://www.iana.org/assignments/iana-ipv6-special-registry/
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.31.196.0", 24], ["192.52.193.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["192.175.48.0", 24], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["2620:4f:8000::", 48], ["3fff::", 20],
] as const) blocked.addSubnet(address, prefix, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

/** Reject special-use ranges and all IPv6 outside ordinary global unicast. */
export function isPublicAddress(ip: string): boolean {
  if (ip.includes("%")) return false;
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  // This also excludes mapped IPv4, NAT64, local, multicast and unspecified IPv6.
  return family === 6 && globalV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
}

type Options = { accept: string[]; maxBytes: number; deadlineMs: number; maxRedirects: number };
type Deps = { resolve?: (host: string) => Promise<string[]>; allow?: (ip: string) => boolean };
const resolveHost = async (host: string) => (await lookup(host, { all: true, verbatim: true })).map((answer) => answer.address);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function validateUrl(value: string): URL {
  const url = new URL(value);
  // WHATWG URL drops scheme-default ports, so any remaining port is nonstandard.
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) throw new UnsafeUrlError();
  url.hash = "";
  return url;
}

/** Race non-cancellable DNS against the same signal used for sockets/body reads. */
function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new UnsafeUrlError());
    signal.addEventListener("abort", abort, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  });
}

export async function safeFetch(value: string, opts: Options, deps: Deps = {}): Promise<{ finalUrl: string; contentType: string; body: string }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!Number.isSafeInteger(opts.maxBytes) || opts.maxBytes < 1 || !Number.isFinite(opts.deadlineMs) || opts.deadlineMs <= 0
      || !Number.isSafeInteger(opts.maxRedirects) || opts.maxRedirects < 0 || !opts.accept.length
      || opts.accept.some((type) => !["text/html", "application/json"].includes(type))) throw new UnsafeUrlError();
    const maxBytes = Math.min(opts.maxBytes, 1024 * 1024);
    const maxRedirects = Math.min(opts.maxRedirects, 3);
    timer = setTimeout(() => controller.abort(), Math.min(opts.deadlineMs, 5000));
    const resolve = deps.resolve ?? resolveHost;
    const allow = deps.allow ?? isPublicAddress;
    let url = validateUrl(value);
    for (let redirects = 0; ; redirects++) {
      controller.signal.throwIfAborted();
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const addresses = isIP(host) ? [host] : await abortable(resolve(host), controller.signal);
      controller.signal.throwIfAborted();
      // Reject a mixed public/private DNS response; never fall back to another answer.
      if (!addresses.length || addresses.some((ip) => !isIP(ip) || !allow(ip))) throw new UnsafeUrlError();
      const address = addresses[0];
      const family = isIP(address);
      const pinnedLookup: LookupFunction = (_host, options, callback) => {
        if (options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      };
      // Keep the URL's hostname for Host, SNI and certificate verification. A fresh
      // agent per hop prevents a pooled socket bypassing the next hop's DNS check.
      const agent = new Agent({ connect: { lookup: pinnedLookup, family, autoSelectFamily: false }, connections: 1 });
      try {
        const response = await request(url, {
          dispatcher: agent, method: "GET", signal: controller.signal,
          // A plain Undici Agent has no redirect interceptor; follow only below.
          headers: { accept: opts.accept.join(", "), "accept-encoding": "identity" },
        });
        try {
          if (REDIRECTS.has(response.statusCode)) {
            const location = response.headers.location;
            if (redirects >= maxRedirects || typeof location !== "string") throw new UnsafeUrlError();
            url = validateUrl(new URL(location, url).href);
            continue;
          }
          if (response.statusCode < 200 || response.statusCode >= 300) throw new UnsafeUrlError();
          const rawType = response.headers["content-type"];
          const contentType = typeof rawType === "string" ? rawType.split(";")[0].trim().toLowerCase() : "";
          const encoding = response.headers["content-encoding"];
          if (!opts.accept.includes(contentType) || (encoding && encoding !== "identity")) throw new UnsafeUrlError();
          const length = response.headers["content-length"];
          if (length && Number(length) > maxBytes) throw new UnsafeUrlError();
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of response.body) {
            controller.signal.throwIfAborted();
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            size += bytes.length;
            if (size > maxBytes) throw new UnsafeUrlError();
            chunks.push(bytes);
          }
          controller.signal.throwIfAborted();
          return { finalUrl: url.href, contentType, body: Buffer.concat(chunks, size).toString("utf8") };
        } finally {
          // Undici emits an abort error when an unread body is destroyed.
          // Consume that cleanup event; request/read failures still reach catch.
          response.body.on("error", () => undefined);
          response.body.destroy();
        }
      } finally {
        await agent.destroy();
      }
    }
  } catch {
    // Never expose DNS answers, internal addresses, parser errors or TLS details.
    throw new UnsafeUrlError();
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    controller.abort();
  }
}
