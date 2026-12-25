import { vi } from "vitest";

export function setR2Env() {
  vi.stubEnv("R2_ACCOUNT_ID", "account");
  vi.stubEnv("R2_ACCESS_KEY_ID", "key-id");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "key-secret");
  vi.stubEnv("R2_BUCKET", "bucket");
}
export function clearR2Env() {
  for (const name of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) vi.stubEnv(name, "");
}

type Failure = { method: string; status: number | "offline" | "cut" };

/** Stands in for R2: the files it holds, and a way to make every call of one method fail. */
export function fakeR2({ pageSize = 1000 } = {}) {
  setR2Env();
  const files = new Map<string, { body: Uint8Array<ArrayBuffer>; type: string }>();
  const state: { files: typeof files; calls: string[]; fail: Failure | null } = { files, calls: [], fail: null };
  vi.stubGlobal("fetch", vi.fn(async (address: string, init: RequestInit) => {
    // Next's own fetch turns the body of a Request into a stream, and R2 wants to know the length.
    if (typeof address !== "string") throw new Error("Send an address and settings, not a Request");
    if (init.body && !(init.body instanceof Uint8Array)) throw new Error("The body has no known length");
    const input = new Request(address, init);
    const url = new URL(input.url);
    if (url.host !== "account.r2.cloudflarestorage.com" || !input.headers.get("authorization")?.startsWith("AWS4-HMAC-SHA256 ")) throw new Error(`Not a signed call to R2: ${url}`);
    const [, bucket, ...rest] = url.pathname.split("/");
    if (bucket !== "bucket") throw new Error(`Wrong bucket: ${bucket}`);
    const key = decodeURIComponent(rest.join("/"));
    state.calls.push(`${input.method} ${key}`);
    if (state.fail?.method === input.method) {
      if (state.fail.status === "offline") throw new TypeError("fetch failed");
      if (state.fail.status === "cut") return new Response(new ReadableStream({ pull: (stream) => stream.error(new DOMException("slow", "TimeoutError")) }));
      return new Response("<Error><Code>Nope</Code></Error>", { status: state.fail.status });
    }
    if (input.method === "PUT") {
      files.set(key, { body: new Uint8Array(await input.arrayBuffer()), type: input.headers.get("content-type") ?? "" });
      return new Response(null);
    }
    if (input.method === "DELETE") {
      files.delete(key);
      return new Response(null, { status: 204 });
    }
    if (url.searchParams.get("list-type") === "2") {
      const keys = [...files.keys()].filter((k) => k.startsWith(url.searchParams.get("prefix") ?? "")).sort().slice(0, pageSize);
      return new Response(`<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}</ListBucketResult>`);
    }
    const file = files.get(key);
    return file ? new Response(file.body, { headers: { "Content-Type": file.type } }) : new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
  }));
  return state;
}
