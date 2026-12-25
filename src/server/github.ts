import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { isRepoName } from "@/lib/fern/github-issues";
import { RefusedError } from "@/lib/fern/refused";

// The GitHub App is for reading issues. It is not a way to sign in, so it is kept apart from the accounts of Better Auth.
// Nothing here writes to GitHub, and no message holds a token or what GitHub said.

const API = "https://api.github.com";
const TIMEOUT_MS = 15_000;
const STATE_MS = 10 * 60_000;
/** A token this close to its end is renewed first, so that it lasts through an import. */
const RENEW_BEFORE_MS = 5 * 60_000;

/** `reconnect` can only be solved by connecting again. */
export class GithubError extends RefusedError {
  constructor(readonly kind: "reconnect" | "access" | "limit" | "down", message: string) { super(message); }
}
const reconnect = () => new GithubError("reconnect", "Fern lost its access to GitHub. Connect GitHub again.");
const down = () => new GithubError("down", "GitHub is not answering right now. Try again in a few minutes.");

type Config = { clientId: string; clientSecret: string; slug: string };
/** Null when this copy of Fern has no GitHub App. Everything about GitHub is then left out. */
export function githubConfig(): Config | null {
  const { GITHUB_APP_CLIENT_ID: clientId, GITHUB_APP_CLIENT_SECRET: clientSecret, GITHUB_APP_SLUG: slug } = process.env;
  return clientId && clientSecret && slug && /^[\w-]+$/.test(slug) ? { clientId, clientSecret, slug } : null;
}
function config(): Config {
  const found = githubConfig();
  if (!found) throw new RefusedError("GitHub is not set up for this copy of Fern");
  return found;
}

const secret = () => {
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key) throw new Error("BETTER_AUTH_SECRET is needed to keep GitHub tokens");
  return key;
};
const lock = (data: string) => symmetricEncrypt({ key: secret(), data });
const unlock = (data: string) => symmetricDecrypt({ key: secret(), data });
const callbackUrl = () => new URL("/api/github/callback", process.env.BETTER_AUTH_URL).toString();
export const installUrl = () => `https://github.com/apps/${config().slug}/installations/new`;

/** Reads what GitHub sent. An answer that looks different is GitHub's trouble, not something the person typed. */
export function readAs<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const read = schema.safeParse(value);
  if (read.success) return read.data;
  console.error("[github] an answer was not as expected at", read.error.issues[0].path.join("."));
  throw down();
}

/** Any failure to get an answer is the same to the person: GitHub cannot be reached. */
async function call(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw down();
  }
}

// ---- connecting ----

const PLACES = { settings: "/settings?tab=connections", import: "/projects/import" } as const;
export type ReturnTo = keyof typeof PLACES;
const stateSchema = z.object({ state: z.string(), verifier: z.string(), userId: z.string(), to: z.enum(["settings", "import"]), until: z.number() });
export const STATE_COOKIE = "fern_github";
export const placeOf = (to: ReturnTo): string => PLACES[to];

/** Only sent back to the pages that finish connecting. */
export const stateCookie = (maxAge: number) =>
  ({ httpOnly: true, sameSite: "lax", secure: !!process.env.BETTER_AUTH_URL?.startsWith("https:"), path: "/api/github", maxAge }) as const;

/** The address to send someone to, and the sealed note their browser brings back. Only the person who started can finish. */
export async function beginConnect(userId: string, to: ReturnTo, now = Date.now()): Promise<{ url: string; note: string; maxAge: number }> {
  const [state, verifier] = [randomBytes(32).toString("base64url"), randomBytes(32).toString("base64url")];
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: config().clientId, redirect_uri: callbackUrl(), state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  }).toString();
  return { url: url.toString(), note: await lock(JSON.stringify({ state, verifier, userId, to, until: now + STATE_MS })), maxAge: STATE_MS / 1000 };
}

/** What the browser brought back, or null when it is not from this person, this attempt, or the last ten minutes. */
export async function readNote(userId: string, note: string | undefined, state: string | null, now = Date.now()): Promise<{ verifier: string; to: ReturnTo } | null> {
  if (!note || !state) return null;
  try {
    const read = stateSchema.parse(JSON.parse(await unlock(note)));
    return read.state === state && read.userId === userId && read.until > now ? { verifier: read.verifier, to: read.to } : null;
  } catch {
    return null;
  }
}

const tokenSchema = z.object({
  access_token: z.string().min(1), expires_in: z.number().positive().optional(),
  refresh_token: z.string().min(1).optional(), refresh_token_expires_in: z.number().positive().optional(),
});
type Tokens = z.infer<typeof tokenSchema>;

/** Null when GitHub refuses, which it says with a normal answer that holds an error instead of a token. */
async function askToken(params: Record<string, string>): Promise<Tokens | null> {
  const { clientId, clientSecret } = config();
  const res = await call("https://github.com/login/oauth/access_token", {
    method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...params }),
  });
  if (res.status >= 500 || res.status === 429) throw down();
  const body: unknown = await res.json().catch(() => null);
  if (body && typeof body === "object" && "error" in body) {
    // A wrong secret is for whoever runs Fern to solve; the person's connection is fine.
    if (body.error === "incorrect_client_credentials") {
      console.error("[github] the app's client id or secret is wrong");
      throw down();
    }
    return null;
  }
  return readAs(tokenSchema, body);
}

const columns = async (t: Tokens, now: number) => ({
  accessToken: await lock(t.access_token), refreshToken: t.refresh_token ? await lock(t.refresh_token) : null, needsReconnect: false,
  accessExpiresAt: t.expires_in ? new Date(now + t.expires_in * 1000) : null,
  refreshExpiresAt: t.refresh_token_expires_in ? new Date(now + t.refresh_token_expires_in * 1000) : null,
});

/** Trades the code GitHub gave for tokens, and keeps them for this person. */
export async function finishConnect(userId: string, code: string, verifier: string, now = Date.now()): Promise<void> {
  const tokens = await askToken({ code, code_verifier: verifier, redirect_uri: callbackUrl() });
  if (!tokens) throw reconnect();
  const { login } = readAs(z.object({ login: z.string().min(1).max(100) }), (await get(tokens.access_token, "/user")).body);
  const data = { login, ...await columns(tokens, now) };
  await db.githubConnection.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

export type GithubStatus = { state: "off" } | { state: "none" } | { state: "connected" | "reconnect"; login: string; manageUrl: string };

export async function githubStatus(userId: string): Promise<GithubStatus> {
  if (!githubConfig()) return { state: "off" };
  const row = await db.githubConnection.findUnique({ where: { userId }, select: { login: true, needsReconnect: true } });
  return row ? { state: row.needsReconnect ? "reconnect" : "connected", login: row.login, manageUrl: installUrl() } : { state: "none" };
}

/** Forgets the tokens, whatever GitHub answers, and asks GitHub to end them too. */
export async function disconnectGithub(userId: string): Promise<void> {
  const token = await accessToken(userId).catch(() => null);
  await db.githubConnection.deleteMany({ where: { userId } });
  const app = githubConfig();
  if (!token || !app) return;
  await call(`${API}/applications/${app.clientId}/grant`, {
    method: "DELETE", body: JSON.stringify({ access_token: token }),
    headers: { accept: "application/vnd.github+json", authorization: `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString("base64")}` },
  }).catch(() => {});
}

/**
 * A token that works now. A renewal ends the old pair at once, so it is made with the row locked: a second request
 * waits, and then finds the new one.
 */
async function accessToken(userId: string, now = Date.now()): Promise<string> {
  config();
  const row = await db.githubConnection.findUnique({ where: { userId } });
  if (!row || row.needsReconnect) throw reconnect();
  const fresh = (r: { accessExpiresAt: Date | null }) => !r.accessExpiresAt || r.accessExpiresAt.getTime() - now > RENEW_BEFORE_MS;
  const read = (sealed: string) => unlock(sealed).catch(() => null);
  const token = fresh(row) ? await read(row.accessToken) : await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "GithubConnection" WHERE "userId" = ${userId} FOR UPDATE`;
    const latest = await tx.githubConnection.findUnique({ where: { userId } });
    if (!latest || latest.needsReconnect) return null;
    if (fresh(latest)) return read(latest.accessToken);
    const refresh = latest.refreshToken && await read(latest.refreshToken);
    const tokens = refresh ? await askToken({ grant_type: "refresh_token", refresh_token: refresh }) : null;
    if (!tokens) return null;
    await tx.githubConnection.update({ where: { userId }, data: await columns(tokens, now) });
    return tokens.access_token;
  }, { timeout: TIMEOUT_MS + 10_000, maxWait: 10_000 });
  if (token) return token;
  await lost(userId, row.accessToken);
  throw reconnect();
}

/** Only for the token that was refused: the person may have connected again meanwhile. */
const lost = (userId: string, sealed: string) =>
  db.githubConnection.updateMany({ where: { userId, accessToken: sealed }, data: { needsReconnect: true } });

// ---- reading ----

type Answer = { body: unknown; last: number };

async function get(token: string, path: string): Promise<Answer> {
  const res = await call(API + path, { headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28", "user-agent": "fern" } });
  if (res.ok) {
    const last = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(res.headers.get("link") ?? "")?.[1];
    return { body: await res.json().catch(() => { throw down(); }), last: last ? Number(last) : 1 };
  }
  if (res.status === 401) throw reconnect();
  const wait = Number(res.headers.get("retry-after")) || (res.headers.get("x-ratelimit-remaining") === "0" ? Number(res.headers.get("x-ratelimit-reset")) - Date.now() / 1000 : 0);
  if (res.status === 429 || (res.status === 403 && wait)) {
    const minutes = Math.max(1, Math.ceil((wait || 60) / 60));
    throw new GithubError("limit", `GitHub is limiting requests. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
  }
  if (res.status >= 500) throw down();
  throw new GithubError("access", "Fern cannot read that on GitHub. Check which repositories it may see.");
}

export type Github = {
  one: (path: string) => Promise<unknown>;
  /** Every page of a list, up to `pages` of a hundred. `more` says there were others. */
  all: (path: string, pages: number, list?: (body: unknown) => unknown) => Promise<{ items: unknown[]; more: boolean }>;
};

const AT_ONCE = 8;
/** Runs `work` for every item, a few at a time and in order. Once one fails, no other is started. */
export async function inTurns<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await work(items[i]);
      } catch (error) {
        next = items.length;
        throw error;
      }
    }
  }));
  return results;
}

/** GitHub as this person sees it. */
export async function openGithub(userId: string): Promise<Github> {
  const token = await accessToken(userId);
  const read = async (path: string) => {
    try {
      return await get(token, path);
    } catch (error) {
      if (error instanceof GithubError && error.kind === "reconnect") {
        const row = await db.githubConnection.findUnique({ where: { userId }, select: { accessToken: true } });
        // One renewed since then is another token, which was not refused.
        if (row && await unlock(row.accessToken).catch(() => null) === token) await lost(userId, row.accessToken);
      }
      throw error;
    }
  };
  return {
    one: async (path) => (await read(path)).body,
    all: async (path, pages, list = (body) => body) => {
      const page = (n: number) => read(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${n}`);
      const first = await page(1);
      const rest = await inTurns(Array.from({ length: Math.min(first.last, pages) - 1 }, (_, i) => i + 2), page);
      return { items: [first, ...rest].flatMap(({ body }) => readAs(z.array(z.unknown()), list(body))), more: first.last > pages };
    },
  };
}

/** Whether the app was given any repositories yet. Connecting an account does not do that. */
export async function hasInstallation(userId: string): Promise<boolean> {
  const { installations } = readAs(z.object({ installations: z.array(z.unknown()) }), await (await openGithub(userId)).one("/user/installations?per_page=1"));
  return installations.length > 0;
}

export function repoPath(repo: string): string {
  if (!isRepoName(repo)) throw new RefusedError("That is not a repository");
  return `/repos/${repo.split("/").map(encodeURIComponent).join("/")}`;
}
