import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http, { type RequestListener } from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { UnsafeUrlError, isPublicAddress, safeFetch } from "./safe-fetch";

const PUBLIC = "93.184.216.34";
const options = { accept: ["text/html"], maxBytes: 1024 * 1024, deadlineMs: 1000, maxRedirects: 3 };
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const servers: http.Server[] = [];
const seenAddresses: string[] = [];
let httpPort = 0;
let httpsPort = 0;
let trustTestCertificate = true;
const realConnect = net.connect;
const realTlsConnect = tls.connect;

// The environment cannot bind privileged ports or assign a public IP locally.
// Change only test transport routing: preserve and inspect the production lookup,
// translate the fixture public address to loopback, and route to ephemeral ports.
function route(socketOptions: net.TcpNetConnectOpts): net.TcpNetConnectOpts {
  const lookup = socketOptions.lookup;
  return {
    ...socketOptions,
    port: Number(socketOptions.port) === 443 ? httpsPort : httpPort,
    lookup: lookup ? (host, opts, callback) => lookup(host, opts, (error, address, family) => {
      if (error) return callback(error, address, family);
      const translate = (ip: string) => {
        seenAddresses.push(ip);
        return ip === PUBLIC ? "127.0.0.1" : ip;
      };
      if (Array.isArray(address)) callback(null, address.map((a) => ({ ...a, address: translate(a.address) })));
      else callback(null, translate(address), family);
    }) : undefined,
  };
}

beforeEach(() => {
  httpPort = 0; httpsPort = 0; trustTestCertificate = true; seenAddresses.length = 0;
  vi.spyOn(net, "connect").mockImplementation(((opts: net.TcpNetConnectOpts) => realConnect(route(opts))) as typeof net.connect);
  vi.spyOn(tls, "connect").mockImplementation(((opts: tls.ConnectionOptions & net.TcpNetConnectOpts) => realTlsConnect({
    ...route(opts), ...(trustTestCertificate ? { ca: CERT } : {}),
  })) as typeof tls.connect);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  })));
});

async function serve(handler: RequestListener, secure = false) {
  const server = secure ? https.createServer({ key: KEY, cert: CERT }, handler) : http.createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  servers.push(server);
  const port = (server.address() as net.AddressInfo).port;
  if (secure) httpsPort = port; else httpPort = port;
  return server;
}
const html: RequestListener = (_req, res) => { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end("<title>OK</title>"); };
const publicDns = { resolve: async () => [PUBLIC] };
async function refused(promise: ReturnType<typeof safeFetch>) {
  // Check both the exact class and one non-diagnostic message for all refusals.
  const error = await promise.then(() => null, (error: unknown) => error);
  expect(error).toBeInstanceOf(UnsafeUrlError);
  expect(error).toMatchObject({ message: "Could not fetch URL" });
  expect(error).not.toHaveProperty("cause");
}

describe("public IP policy", () => {
  it.each([
    "127.0.0.1", "127.255.255.254", "10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "0.0.0.0", "0.1.2.3", "100.64.0.1", "100.127.255.255", "192.0.0.1",
    "192.0.2.1", "192.88.99.1", "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1",
    "224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255", "::", "::1", "fc00::1", "fdff::1",
    "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:93.184.216.34", "::127.0.0.1",
    "64:ff9b::7f00:1", "64:ff9b:1::1", "100::1", "2001::1", "2001:db8::1", "2002:7f00:1::", "3fff::1",
    "5f00::1", "2001:4860:4860::8888%lo0", "example.com", "bad", "999.0.0.1",
  ])("rejects special/reserved or malformed address %s", (ip) => { expect(isPublicAddress(ip)).toBe(false); });
  it.each([PUBLIC, "1.1.1.1", "8.8.8.8", "172.15.255.255", "172.32.0.1", "100.128.0.1", "2001:4860:4860::8888", "2606:4700:4700::1111"])("accepts public address %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });
});

describe("safe fetch", () => {
  it.each(["ftp://public.test/", "file:///etc/passwd", "http://user:pw@public.test/", "http://user@public.test/", "http://public.test:8080/", "https://public.test:444/", "http://"])("refuses unsafe URL %s before a socket opens", async (url) => {
    await serve(html, url.startsWith("https:"));
    await refused(safeFetch(url, options, publicDns));
    expect(net.connect).not.toHaveBeenCalled();
    expect(tls.connect).not.toHaveBeenCalled();
  });
  it("fetches from a real local server through the explicit test-only allow override", async () => {
    await serve(html);
    const response = await safeFetch("http://public.test/", options, { resolve: async () => ["127.0.0.1"], allow: () => true });
    expect(response).toEqual({ finalUrl: "http://public.test/", contentType: "text/html", body: "<title>OK</title>" });
    expect(seenAddresses).toEqual(["127.0.0.1"]);
  });
  it("pins the validated public DNS answer for the actual socket and preserves Host", async () => {
    const hits: string[] = [];
    await serve((req, res) => { hits.push(req.headers.host ?? ""); html(req, res); });
    const resolve = vi.fn().mockResolvedValueOnce([PUBLIC]).mockResolvedValue(["127.0.0.1"]);
    expect((await safeFetch("http://public.test/", options, { resolve })).body).toContain("OK");
    expect(resolve).toHaveBeenCalledExactlyOnceWith("public.test");
    expect(seenAddresses).toEqual([PUBLIC]);
    expect(hits).toEqual(["public.test"]);
  });
  it("preserves TLS servername, hostname verification and Host when connecting to the pinned address", async () => {
    const hosts: string[] = [];
    const server = await serve((req, res) => { hosts.push(req.headers.host ?? ""); html(req, res); }, true);
    const names: string[] = [];
    server.on("secureConnection", (socket: tls.TLSSocket) => names.push(socket.servername || ""));
    expect((await safeFetch("https://public.test/", options, publicDns)).body).toContain("OK");
    expect(names).toEqual(["public.test"]);
    expect(hosts).toEqual(["public.test"]);
    expect(seenAddresses).toEqual([PUBLIC]);
    await refused(safeFetch("https://wrong.test/", options, publicDns));
    trustTestCertificate = false;
    await refused(safeFetch("https://public.test/", options, publicDns));
    expect(hosts).toEqual(["public.test"]);
  });
  it.each([["127.0.0.1"], [PUBLIC, "10.0.0.1"], ["::1", PUBLIC], [], ["not-an-IP"]])("refuses unsafe/empty/mixed DNS answers %j", async (...addresses: string[]) => {
    await serve(html);
    await refused(safeFetch("http://public.test/", options, { resolve: async () => addresses }));
    expect(net.connect).not.toHaveBeenCalled();
  });
  it.each(["http://127.0.0.1/", "http://2130706433/", "http://0x7f000001/", "http://127.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://169.254.169.254/"])("refuses literal or normalized internal URL %s without DNS", async (url) => {
    const resolve = vi.fn(async () => [PUBLIC]);
    await refused(safeFetch(url, options, { resolve }));
    expect(resolve).not.toHaveBeenCalled();
    expect(net.connect).not.toHaveBeenCalled();
    expect(tls.connect).not.toHaveBeenCalled();
  });
  it("normalizes DNS and connection failures to the generic refusal", async () => {
    await refused(safeFetch("http://public.test/", options, { resolve: async () => { throw new Error("secret DNS diagnostic"); } }));
    await serve((_req, res) => res.socket?.destroy());
    await refused(safeFetch("http://public.test/", options, publicDns));
  });
  it("resolves and checks every redirect, including a later private hop", async () => {
    const paths: string[] = [];
    await serve((req, res) => {
      paths.push(req.url ?? "");
      res.writeHead(302, { Location: req.url === "/start" ? "http://second.test/middle" : "http://third.test/final" }); res.end();
    });
    const resolve = vi.fn(async (host: string) => host === "third.test" ? ["127.0.0.1"] : [PUBLIC]);
    await refused(safeFetch("http://public.test/start", options, { resolve }));
    expect(resolve.mock.calls.map(([host]) => host)).toEqual(["public.test", "second.test", "third.test"]);
    expect(paths).toEqual(["/start", "/middle"]);
  });
  it("revalidates a same-host redirect DNS answer rather than reusing a prior socket", async () => {
    let hits = 0;
    await serve((_req, res) => { hits++; res.writeHead(302, { Location: "/next" }); res.end(); });
    const resolve = vi.fn().mockResolvedValueOnce([PUBLIC]).mockResolvedValue(["127.0.0.1"]);
    await refused(safeFetch("http://public.test/", options, { resolve }));
    expect(hits).toBe(1); expect(resolve).toHaveBeenCalledTimes(2);
  });
  it("checks a private redirect with an allow override that permits only the first hop", async () => {
    let hits = 0;
    await serve((_req, res) => { hits++; res.writeHead(302, { Location: "http://127.0.0.1/private" }); res.end(); });
    const allow = vi.fn((ip: string) => ip === PUBLIC);
    await refused(safeFetch("http://public.test/", options, { ...publicDns, allow }));
    expect(allow).toHaveBeenCalledWith("127.0.0.1"); expect(hits).toBe(1);
  });
  it.each(["ftp://public.test/file", "http://user:pw@public.test/", "http://public.test:8080/"])("revalidates redirect scheme/credentials/port: %s", async (location) => {
    let hits = 0;
    await serve((_req, res) => { hits++; res.writeHead(302, { Location: location }); res.end(); });
    await refused(safeFetch("http://public.test/", options, publicDns));
    expect(hits).toBe(1);
  });
  it.each([301, 302, 303, 307, 308])("follows a relative redirect with status %i after validation", async (status) => {
    await serve((req, res) => {
      if (req.url === "/start") { res.writeHead(status, { Location: "/final" }); res.end(); }
      else html(req, res);
    });
    expect((await safeFetch("http://public.test/start", options, publicDns)).finalUrl).toBe("http://public.test/final");
    await refused(safeFetch("http://public.test/start", { ...options, maxRedirects: 0 }, publicDns));
  });
  it("permits three redirects but refuses a fourth, including when options try to raise the cap", async () => {
    let target = 3;
    const hits: number[] = [];
    await serve((req, res) => {
      const step = Number(req.url?.slice(1)); hits.push(step);
      if (step < target) { res.writeHead(302, { Location: `/${step + 1}` }); res.end(); } else html(req, res);
    });
    expect((await safeFetch("http://public.test/0", options, publicDns)).finalUrl).toBe("http://public.test/3");
    expect(hits).toEqual([0, 1, 2, 3]);
    target = 4; hits.length = 0;
    await refused(safeFetch("http://public.test/0", { ...options, maxRedirects: 99 }, publicDns));
    expect(hits).toEqual([0, 1, 2, 3]);
  });
  it.each(["application/json", "image/png", "text/html-evil", ""])("refuses unaccepted content type %s", async (contentType) => {
    await serve((_req, res) => { if (contentType) res.setHeader("Content-Type", contentType); res.end("{}"); });
    await refused(safeFetch("http://public.test/", options, publicDns));
  });
  it("accepts the explicit JSON path and normalizes media type parameters/case", async () => {
    await serve((_req, res) => { res.setHeader("Content-Type", "Application/JSON; charset=utf-8"); res.end('{"title":"OK"}'); });
    expect(await safeFetch("http://public.test/", { ...options, accept: ["application/json"] }, publicDns)).toMatchObject({ contentType: "application/json", body: '{"title":"OK"}' });
  });
  it("rejects failed HTTP statuses and compressed content rather than interpreting it as HTML", async () => {
    await serve((req, res) => {
      if (req.url === "/error") res.statusCode = 500;
      else res.setHeader("Content-Encoding", "gzip");
      html(req, res);
    });
    await refused(safeFetch("http://public.test/error", options, publicDns));
    await refused(safeFetch("http://public.test/compressed", options, publicDns));
  });
  it("enforces the byte cap while streaming, without Content-Length or waiting for EOF", async () => {
    let closed!: () => void;
    const disconnected = new Promise<void>((resolve) => { closed = resolve; });
    await serve((_req, res) => {
      res.on("close", closed); res.setHeader("Content-Type", "text/html");
      res.write("éé");
      setTimeout(() => { if (!res.destroyed) res.write("é"); }, 30);
      // Intentionally never end: refusal must happen on the over-limit chunk.
    });
    const start = performance.now();
    await refused(safeFetch("http://public.test/", { ...options, maxBytes: 5, deadlineMs: 1000 }, publicDns));
    expect(performance.now() - start).toBeLessThan(700);
    await disconnected;
  });
  it("accepts exactly the byte limit and enforces the hard 1 MiB cap", async () => {
    await serve((req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end(req.url === "/exact" ? "éé" : Buffer.alloc(1024 * 1024 + 1, 120));
    });
    expect((await safeFetch("http://public.test/exact", { ...options, maxBytes: 4 }, publicDns)).body).toBe("éé");
    await refused(safeFetch("http://public.test/big", { ...options, maxBytes: 2 * 1024 * 1024 }, publicDns));
  });
  it("caps the entire operation at five seconds even if the caller asks for longer", async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const outcome = refused(safeFetch("http://public.test/", { ...options, deadlineMs: 60_000 }, {
        resolve: () => new Promise(() => {}),
      })).then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(4999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toBe(true);
      await outcome;
    } finally { vi.useRealTimers(); }
  });
  it("uses real default DNS to reject localhost without opening a connection", async () => {
    await refused(safeFetch("http://localhost/", options));
    expect(net.connect).not.toHaveBeenCalled();
  });
  it("bounds stalled DNS itself without waiting for the resolver", async () => {
    const start = performance.now();
    await refused(safeFetch("http://public.test/", { ...options, deadlineMs: 50 }, { resolve: () => new Promise(() => {}) }));
    expect(performance.now() - start).toBeLessThan(500);
    expect(net.connect).not.toHaveBeenCalled();
  });
  it("aborts before headers arrive", async () => {
    await serve(() => { /* never send headers */ });
    await refused(safeFetch("http://public.test/", { ...options, deadlineMs: 60 }, publicDns));
  });
  it("uses one end-to-end budget for DNS, redirects and body rather than resetting each phase", async () => {
    const paths: string[] = [];
    await serve((req, res) => {
      paths.push(req.url ?? "");
      setTimeout(() => {
        if (res.destroyed) return;
        if (req.url === "/start") { res.writeHead(302, { Location: "/body" }); res.end(); }
        else { res.setHeader("Content-Type", "text/html"); res.write("first"); setTimeout(() => res.end("last"), 150); }
      }, 100);
    });
    const resolve = async () => { await delay(100); return [PUBLIC]; };
    const start = performance.now();
    await refused(safeFetch("http://public.test/start", { ...options, deadlineMs: 500 }, { resolve }));
    expect(paths).toEqual(["/start", "/body"]);
    expect(performance.now() - start).toBeLessThan(800);
  });
});

// Public test-only TLS fixture, never used outside this test.
const KEY = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQCmIi/UFYzmHWSD
JQxjtV8wjSInbNbY47m/O8unAWpSYBQwROnO0jNh3Q8VCuTpKxI1RX3Sa2NVS7CN
go58O4MkD/p3Tox18JE0ZOsXpatTe1GSXGVz6vc6Uz6m/MKKIz2ua/NvpJnCi4Fk
TjtWXMA4O6HpLOw/dBM+k12gQsfix1ytgw/YDzW7vfMKLv69wS2ah3Si62fN+MfL
Bhx5mbXXfnw8YZGGjrmRsOZEVHq/JgcTuXbb8fBxNU8rxhsHduRR60rF7NryaKQ5
IRgcoPDPcT3RURYp7BGWCcl5TNmC5u+3aypV9XhxRgTcn+HPLIuIQoXgSzjIT0p8
8gccYGmZAgMBAAECggEABRXfkS5KMnqUmrOaABzbkbbGRH7vSjMZWt5bluyDCsu8
XnhjkFRMpJqh1S7w0Cbkfys2BWiKYUBogoJsNmcTdfmDvR5zTAJtzXTn4eDNQGhS
WEi6Bcz73aYR8UZkNZqLzzCogmK/Xq5Kyw1egV+kNix0IblBb5VP5/7WkzrsF7fe
JnCeiKwlWaxrgSvgHeB1209X5zT4cR5Q+Fa1Gh/RZKDcPpmrTxHxyfk5eAamCa7N
/uwy0SninxBB+P9HNihf14J6MkPml8GJ2nTHaO28AhG4uNMRQlmFSjj1gs8UAoR3
E1CD3Ba+G+Njhy+Phosfv/71ajDcqfcYbDtvYeo8sQKBgQDfp+ZDmgwPiO2LslPa
s81Wr784YC0UFWdlEamXuYhY/8lZDm+Zy3TQGADVCzwERWIZE9HEIx2YLspJxo/d
cIJKxhxbvrDLRPx7Ru5buII8D3d54ml/e1Jis3KWdAMfwyIKV2SbOTaXbz95wuo5
943juiAREs5qCaTsDhe2Vkrz8QKBgQC+KLfvH0Bh/ZEJ+C4tdzlXPdSJ1zeJasoA
PONMIRO0jINvFH+HoKdebHZpRfgW+08MfDQa/w1yBu+J4o5P6ObJQT5sAae/5tRz
V8pF4SSBIAk7k7DhpaXeMnVKDUSk89pSjpNSV1I13gYr1KVPhf6csBqWePFpv4qo
BY+6sUzYKQKBgQDdC5Ak2Cd7YxWDr+f4iyQyvNf82/ExnEXoOiCneBMuAv/5KK9c
DR2SXWbVKJlUj055AoGbnCkvs27yo3CkpwHe7RYyBrGs9K2lGWGS/TSaL58hs4gZ
GsU+D6T81gQQbEdEeUNRtqYh3S2bJe1hBS4TGG2A8llXq9h4BSWibH7/wQKBgAgt
8jN78aYFZS67mSjlfvbstu6y7jWf/U5jUBefOJzEiobFp/Kqi2h5W+KNWu2KI81S
rl8W53onKDiTITH4v6yafNfifle30x2fAhldZNeVDDCe2rXqDSdwnjDwPyqlPpfc
gCPDk8qzYSqTfATeq6QLwykDzMaSsaEmlBcgt0B5AoGBAJY48zwBjzyDctUOqwPP
x6mxuWYkGK+TfUDum1ixxaIUYjDirkiuMIVAxmOkbgwf6p1jN2ilOZZ/cg9YvsXr
d8fWuw++0j+AhOHT9cztGIERf0R0U4bYB5/YEC/Rsxdcmq7LbswUsonMS3C13hTV
oZZQguP3vKrusRSFom33j5UT
-----END PRIVATE KEY-----
`;
const CERT = `-----BEGIN CERTIFICATE-----
MIIDBDCCAeygAwIBAgIUYSjR2/kPYpBYJY1ZsVz0fXfDA+kwDQYJKoZIhvcNAQEL
BQAwFjEUMBIGA1UEAwwLcHVibGljLnRlc3QwHhcNMjYxMjA3MTkwNTIwWhcNMzYx
MjA0MTkwNTIwWjAWMRQwEgYDVQQDDAtwdWJsaWMudGVzdDCCASIwDQYJKoZIhvcN
AQEBBQADggEPADCCAQoCggEBAKYiL9QVjOYdZIMlDGO1XzCNIids1tjjub87y6cB
alJgFDBE6c7SM2HdDxUK5OkrEjVFfdJrY1VLsI2Cjnw7gyQP+ndOjHXwkTRk6xel
q1N7UZJcZXPq9zpTPqb8woojPa5r82+kmcKLgWROO1ZcwDg7oeks7D90Ez6TXaBC
x+LHXK2DD9gPNbu98wou/r3BLZqHdKLrZ834x8sGHHmZtdd+fDxhkYaOuZGw5kRU
er8mBxO5dtvx8HE1TyvGGwd25FHrSsXs2vJopDkhGByg8M9xPdFRFinsEZYJyXlM
2YLm77drKlX1eHFGBNyf4c8si4hCheBLOMhPSnzyBxxgaZkCAwEAAaNKMEgwHQYD
VR0OBBYEFNZquo76XH7mzVStWNTL/LN9lJJGMA8GA1UdEwEB/wQFMAMBAf8wFgYD
VR0RBA8wDYILcHVibGljLnRlc3QwDQYJKoZIhvcNAQELBQADggEBADeqTUhL/+QB
puvbwb82/PcrmBemfXTCatclfJT/646SVZ8PuFimvbCCawVxNqR5CBNqMYUfpQGe
W0iAfH5RU6Jvl+aL022BVq+nI9nEKCxUa7X+SIgLIJNLP5DATEsYlp0QIz9ROb+N
beSKUMVs4GnM/W8bmNr007gMDQOblNWPhmsSag3LxyOz1m9Oqzb1Kv9TfeB6+Tna
8ZgrcJisorP6ujmyu0YVWpg5CJ38DLYKsQP6u7abw0+MzLem8VBSHy7KYNT3zPne
IPC91ybYB1hsXBiFKWQylFDgwBJOlk6wlhWxOD6Xp2PLvnvHYHP75iSyy2Bke5eX
xU6OWFxy+gk=
-----END CERTIFICATE-----
`;
