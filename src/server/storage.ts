import "server-only";
import { AwsClient } from "aws4fetch";
import { RefusedError } from "@/lib/fern/refused";

const TIMEOUT_MS = 10_000;

type Config = { account: string; keyId: string; secret: string; bucket: string };
/** Null when this copy of Fern has no Cloudflare R2 bucket. Everything about uploads is then left out. */
function r2Config(): Config | null {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: keyId, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = process.env;
  return account && keyId && secret && bucket ? { account, keyId, secret, bucket } : null;
}
export const storageReady = (): boolean => r2Config() !== null;

/** Everything a person uploads is under here, so that deleting their account can delete it. */
export const accountFolder = (userId: string) => `users/${userId}/`;

function unreachable(what: string): RefusedError {
  console.error("[storage]", what);
  return new RefusedError("Fern could not reach its image storage. Try again in a few minutes.");
}

type Answer = { ok: boolean; status: number; body: ArrayBuffer };
/** One request to the bucket. A 404 is given back; any other failure is the same to the person. Keys and signed requests are never logged. */
async function call(method: string, key: string, { body, type, query = "" }: { body?: Uint8Array<ArrayBuffer>; type?: string; query?: string } = {}): Promise<Answer> {
  const config = r2Config();
  if (!config) throw new RefusedError("Image storage is not set up for this copy of Fern");
  const client = new AwsClient({ accessKeyId: config.keyId, secretAccessKey: config.secret, service: "s3", region: "auto" });
  const path = [config.bucket, ...(key ? key.split("/") : [])].map(encodeURIComponent).join("/");
  const { url, headers } = await client.sign(`https://${config.account}.r2.cloudflarestorage.com/${path}${query}`, { method, body, headers: type ? { "Content-Type": type } : undefined });
  let answer: Answer;
  try {
    // Not the client's own fetch, which tries a failed request ten more times, and not the signed Request itself:
    // Next's fetch would send its body as a stream, without the length that R2 asks for.
    const response = await fetch(url, { method, headers, body, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    answer = { ok: response.ok, status: response.status, body: await response.arrayBuffer() };
  } catch (error) {
    throw unreachable(`${method} got no answer: ${error instanceof Error ? error.name : "unknown"}`);
  }
  if (!answer.ok && answer.status !== 404) throw unreachable(`${method} answered ${answer.status}`);
  return answer;
}

export async function saveFile(key: string, body: Uint8Array<ArrayBuffer>, type: string): Promise<void> {
  const { ok, status } = await call("PUT", key, { body, type });
  // Only a bucket that does not exist answers this way.
  if (!ok) throw unreachable(`PUT answered ${status}`);
}

/** Null when there is no such file. */
export async function readFile(key: string): Promise<ArrayBuffer | null> {
  const { ok, body } = await call("GET", key);
  return ok ? body : null;
}

/** A file that is already gone is fine. */
export async function deleteFile(key: string): Promise<void> {
  await call("DELETE", key);
}

/** The files under one account's folder, up to 1,000 at a time. */
export async function listFolder(prefix: string): Promise<string[]> {
  if (!/^users\/[^/]+\/$/.test(prefix)) throw new Error("Not one account's folder");
  const { ok, status, body } = await call("GET", "", { query: `?list-type=2&prefix=${encodeURIComponent(prefix)}` });
  if (!ok) throw unreachable(`list answered ${status}`);
  return [...new TextDecoder().decode(body).matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1]);
}

/** Deletes everything in one account's folder, and says how many files that was. */
export async function deleteFolder(prefix: string): Promise<number> {
  let deleted = 0;
  for (let keys = await listFolder(prefix); keys.length; keys = await listFolder(prefix)) {
    for (const key of keys) await deleteFile(key);
    deleted += keys.length;
  }
  return deleted;
}

export const logoKey = (userId: string, file: string) => `${accountFolder(userId)}logos/${file}`;

/** Deletes a file nothing names any more. When that fails it is only left over, so what the person asked for still succeeds. */
export async function discardFile(key: string): Promise<void> {
  await deleteFile(key).catch(() => console.error("[storage] left over:", key));
}
