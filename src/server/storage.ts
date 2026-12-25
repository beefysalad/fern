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

/** One request to the bucket. A 404 is given back; any other failure is the same to the person. Keys and signed requests are never logged. */
async function call(method: string, key: string, init: RequestInit = {}, query = ""): Promise<Response> {
  const config = r2Config();
  if (!config) throw new RefusedError("Image storage is not set up for this copy of Fern");
  const client = new AwsClient({ accessKeyId: config.keyId, secretAccessKey: config.secret, service: "s3", region: "auto" });
  const path = [config.bucket, ...(key ? key.split("/") : [])].map(encodeURIComponent).join("/");
  // Signed here and sent with fetch, because the client's own fetch tries a failed request ten more times.
  const request = await client.sign(`https://${config.account}.r2.cloudflarestorage.com/${path}${query}`, { ...init, method });
  let response: Response;
  try {
    response = await fetch(request, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw unreachable(`${method} got no answer: ${error instanceof Error ? error.name : "unknown"}`);
  }
  if (!response.ok && response.status !== 404) throw unreachable(`${method} answered ${response.status}`);
  return response;
}

export async function saveFile(key: string, body: Uint8Array<ArrayBuffer>, type: string): Promise<void> {
  const response = await call("PUT", key, { body, headers: { "Content-Type": type } });
  // Only a bucket that does not exist answers this way.
  if (!response.ok) throw unreachable(`PUT answered ${response.status}`);
}

/** Null when there is no such file. */
export async function readFile(key: string): Promise<ArrayBuffer | null> {
  const response = await call("GET", key);
  return response.ok ? response.arrayBuffer() : null;
}

/** A file that is already gone is fine. */
export async function deleteFile(key: string): Promise<void> {
  await call("DELETE", key);
}

/** The files under one account's folder, up to 1,000 at a time. */
export async function listFolder(prefix: string): Promise<string[]> {
  if (!/^users\/[^/]+\/$/.test(prefix)) throw new Error("Not one account's folder");
  const response = await call("GET", "", {}, `?list-type=2&prefix=${encodeURIComponent(prefix)}`);
  if (!response.ok) throw unreachable(`list answered ${response.status}`);
  return [...(await response.text()).matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1]);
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
