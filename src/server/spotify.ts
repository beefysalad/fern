import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { SPOTIFY, type Listening, type Song } from "@/lib/fern/listening";
import { RefusedError } from "@/lib/fern/refused";

// Reads what is playing, and nothing else. Spotify is not a way to sign in: Better Auth does not know it, so it can neither
// start a session with it nor hand its tokens to a page. The tokens are in Better Auth's table only because that has the
// right columns. No message or log holds a token or what Spotify said.

const TIMEOUT_MS = 8_000;
const STATE_MS = 10 * 60_000;
const RENEW_BEFORE_MS = 60_000;
const PROVIDER = "spotify";
/** The only permission Fern asks for. */
const SCOPE = "user-read-currently-playing";
const CALLBACK = "/api/auth/callback/spotify";

type Config = { clientId: string; clientSecret: string; allowed: string[] };
/** Null when this copy of Fern has no Spotify app. */
function spotifyConfig(): Config | null {
  const { SPOTIFY_CLIENT_ID: clientId, SPOTIFY_CLIENT_SECRET: clientSecret, SPOTIFY_ALLOWED_EMAILS: emails } = process.env;
  return clientId && clientSecret ? { clientId, clientSecret, allowed: (emails ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean) } : null;
}
type Person = { id: string; email: string };
/** Spotify lets a personal app serve its owner and five others, so whoever runs Fern lists them. */
const configFor = ({ email }: Person): Config | null => {
  const found = spotifyConfig();
  return found?.allowed.includes(email.toLowerCase()) ? found : null;
};
function config(person: Person): Config {
  const found = configFor(person);
  if (!found) throw new RefusedError("Spotify is not set up for you on this copy of Fern");
  return found;
}

const secret = () => {
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key) throw new Error("BETTER_AUTH_SECRET is needed to keep Spotify tokens");
  return key;
};
const lock = (data: string) => symmetricEncrypt({ key: secret(), data });
const unlock = (data: string) => symmetricDecrypt({ key: secret(), data });

const home = () => new URL(process.env.BETTER_AUTH_URL!);
/** Spotify refuses `localhost`, so for local use it comes back to 127.0.0.1, and `localReturn` leads on from there. */
function callbackUrl(): string {
  const url = new URL(CALLBACK, home());
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  return url.toString();
}
/** Where to go on when Spotify came back to 127.0.0.1 while Fern, with its cookies, is on localhost. Null everywhere else. */
export function localReturn(request: Request): string | null {
  if (home().hostname !== "localhost" || !request.headers.get("host")?.startsWith("127.0.0.1")) return null;
  return new URL(CALLBACK + new URL(request.url).search, home()).toString();
}

/** Spotify did not answer, or asked to be left alone for a while. */
class Busy extends Error {
  constructor(readonly waitMs = 60_000) { super("Spotify is not answering right now. Try again in a few minutes."); }
}

async function call(url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Busy();
  }
  if (res.status === 429) throw new Busy(Math.min(3600, Math.max(15, Number(res.headers.get("retry-after")) || 60)) * 1000);
  if (res.status >= 500) throw new Busy();
  return res;
}

// ---- connecting ----

const noteSchema = z.object({ for: z.literal(PROVIDER), state: z.string(), verifier: z.string(), userId: z.string(), until: z.number() });
export const STATE_COOKIE = "fern_spotify";
/** Only sent back to the page that finishes connecting. */
export const stateCookie = (maxAge: number) =>
  ({ httpOnly: true, sameSite: "lax", secure: home().protocol === "https:", path: CALLBACK, maxAge }) as const;

/** The address to send someone to, and the sealed note their browser brings back. Only the person who started can finish. */
export async function beginConnect(person: Person, now = Date.now()): Promise<{ url: string; note: string; maxAge: number }> {
  const { clientId } = config(person);
  const [state, verifier] = [randomBytes(32).toString("base64url"), randomBytes(32).toString("base64url")];
  const url = new URL("https://accounts.spotify.com/authorize");
  url.search = new URLSearchParams({
    client_id: clientId, response_type: "code", redirect_uri: callbackUrl(), scope: SCOPE, state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  }).toString();
  return { url: url.toString(), note: await lock(JSON.stringify({ for: PROVIDER, state, verifier, userId: person.id, until: now + STATE_MS })), maxAge: STATE_MS / 1000 };
}

/** The verifier, or null when the note is not from this person, this attempt, or the last ten minutes. */
export async function readNote(userId: string, note: string | undefined, state: string | null, now = Date.now()): Promise<string | null> {
  if (!note || !state) return null;
  try {
    const read = noteSchema.parse(JSON.parse(await unlock(note)));
    return read.state === state && read.userId === userId && read.until > now ? read.verifier : null;
  } catch {
    return null;
  }
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive(), refresh_token: z.string().min(1).optional() });
type Tokens = z.infer<typeof tokenSchema>;

/** Null when Spotify refuses the code or the old token. */
async function askToken({ clientId, clientSecret }: Config, params: Record<string, string>): Promise<Tokens | null> {
  const res = await call("https://accounts.spotify.com/api/token", {
    method: "POST", body: new URLSearchParams(params),
    headers: { authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}` },
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) {
    const read = tokenSchema.safeParse(body);
    if (read.success) return read.data;
  } else if (body && typeof body === "object" && "error" in body && body.error === "invalid_grant") return null;
  // A wrong secret, for example. That is for whoever runs Fern to solve; the person's connection is fine.
  console.error("[spotify] asking for a token failed with", res.status);
  throw new Busy();
}

const mine = (userId: string) => ({ providerId_accountId: { providerId: PROVIDER, accountId: userId } });
const columns = async (t: Tokens, now: number) => ({
  accessToken: await lock(t.access_token), accessTokenExpiresAt: new Date(now + t.expires_in * 1000),
  // Spotify only sends a new one when the old one ends.
  ...t.refresh_token && { refreshToken: await lock(t.refresh_token) },
});

/** Trades the code for tokens and keeps them for this person. Fern does not ask who they are on Spotify. */
export async function finishConnect(person: Person, code: string, verifier: string, now = Date.now()): Promise<void> {
  const tokens = await askToken(config(person), { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: callbackUrl() });
  if (!tokens?.refresh_token) throw new RefusedError("Spotify did not agree. Connect again.");
  const data = { ...await columns(tokens, now), scope: SCOPE };
  await db.account.upsert({ where: mine(person.id), create: { id: randomUUID(), providerId: PROVIDER, accountId: person.id, userId: person.id, ...data }, update: data });
}

/** Forgets the tokens. Spotify has no way to end them from here; the person can do that on their Spotify account page. */
export async function disconnectSpotify(userId: string): Promise<void> {
  await db.account.deleteMany({ where: { userId, providerId: PROVIDER } });
}

// ---- reading ----

/**
 * A token that works now, or null when only connecting again helps. `refused` is one Spotify just turned down.
 * Renewed with the row locked, so two tabs do not both do it.
 */
async function accessToken(app: Config, userId: string, refused?: string, now = Date.now()): Promise<string | null> {
  const usable = async (row: { accessToken: string | null; accessTokenExpiresAt: Date | null }) => {
    if (!row.accessToken || !row.accessTokenExpiresAt || row.accessTokenExpiresAt.getTime() - now < RENEW_BEFORE_MS) return null;
    const token = await unlock(row.accessToken).catch(() => null);
    return token === refused ? null : token;
  };
  const row = await db.account.findUnique({ where: mine(userId) });
  if (!row?.refreshToken) return null;
  return await usable(row) ?? await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "account" WHERE "id" = ${row.id} FOR UPDATE`;
    const latest = await tx.account.findUnique({ where: mine(userId) });
    if (!latest?.refreshToken) return null;
    const token = await usable(latest);
    if (token) return token;
    const refresh = await unlock(latest.refreshToken).catch(() => null);
    const tokens = refresh ? await askToken(app, { grant_type: "refresh_token", refresh_token: refresh }) : null;
    // Without tokens the row says: connected before, connect again.
    await tx.account.update({ where: { id: latest.id }, data: tokens ? await columns(tokens, now) : { accessToken: null, refreshToken: null, accessTokenExpiresAt: null } });
    return tokens?.access_token ?? null;
  }, { timeout: TIMEOUT_MS + 5_000, maxWait: 5_000 });
}

const https = (host: RegExp) => z.string().refine((s) => { try { const u = new URL(s); return u.protocol === "https:" && host.test(u.hostname); } catch { return false; } });
const images = z.array(z.object({ url: https(/(^|\.)(scdn\.co|spotifycdn\.com)$/), width: z.number().nullish() })).catch([]);
const link = z.object({ spotify: https(/^open\.spotify\.com$/) }).nullish().catch(null);
const playingSchema = z.object({
  is_playing: z.boolean(),
  item: z.union([
    z.object({ name: z.string(), artists: z.array(z.object({ name: z.string() })), album: z.object({ images }).catch({ images: [] }), external_urls: link }),
    z.object({ name: z.string(), show: z.object({ name: z.string() }), images, external_urls: link }),
  ]).nullish().catch(null),
});

/** The song or episode in Spotify's answer. Null for silence, a pause and an ad. */
function songIn(body: unknown): Song | null {
  const read = playingSchema.safeParse(body);
  if (!read.success || !read.data.is_playing || !read.data.item) return null;
  const { item } = read.data;
  const [by, covers] = "show" in item ? [item.show.name, item.images] : [item.artists.map((a) => a.name).filter(Boolean).join(", "), item.album.images];
  // The smallest one that is still sharp at 56 pixels.
  const cover = covers.filter((i) => (i.width ?? 300) >= 112).sort((a, b) => (a.width ?? 300) - (b.width ?? 300))[0] ?? covers[0];
  return { title: item.name.slice(0, 300), by: by.slice(0, 300), cover: cover?.url ?? null, url: item.external_urls?.spotify ?? SPOTIFY };
}

/** What this person is listening to now. */
export async function listeningNow(person: Person): Promise<Listening> {
  const app = configFor(person);
  if (!app) return { state: "off" };
  if (!await db.account.count({ where: { userId: person.id, providerId: PROVIDER } })) return { state: "none" };
  try {
    let refused: string | undefined;
    for (let tries = 0; tries < 2; tries++) {
      const token = await accessToken(app, person.id, refused);
      if (!token) return { state: "reconnect" };
      const res = await call("https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode", { headers: { authorization: `Bearer ${token}` } });
      if (res.status === 204) return { state: "on", song: null };
      if (res.ok) return { state: "on", song: songIn(await res.json().catch(() => null)) };
      if (res.status === 403) return { state: "denied" };
      if (res.status !== 401) throw new Busy();
      refused = token;
    }
    throw new Busy();
  } catch (error) {
    if (error instanceof Busy) return { state: "busy", waitMs: error.waitMs };
    throw error;
  }
}
