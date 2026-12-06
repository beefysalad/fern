# Better Auth setup (Fern)

Step-by-step setup for the auth in this repo: Better Auth with Prisma 7 and Postgres, email and password plus Google, on Next.js 16 (App Router, `cacheComponents` on). Every step below matches code that already exists in Fern, so you can use it to re-create the setup or to understand how it fits together.

Versions in use: `better-auth` and `@better-auth/prisma-adapter` pinned at `1.7.18`, Prisma `7.10.1`.

> **Status in this repo:** steps 1 to 8 are already done and committed. The packages are installed, the auth tables are migrated, and `auth.ts`, the route handler, the client, `proxy.ts` and the session helpers all exist. Those steps are written out so the setup can be re-created from scratch in a new project or on a new machine. On this repo you only need to run `npm install` once on a fresh clone, then do the parts that are still yours: step 9 (Google credentials) and step 12 (Vercel).

---

## 1. Install

```bash
npm install better-auth@1.7.18 @better-auth/prisma-adapter@1.7.18
```

Keep both pinned to the same version. Prisma, `@prisma/client` and `@prisma/adapter-pg` stay on 7.x (`7.10.1`); do not upgrade them with `@latest`.

## 2. Environment variables

Add to `.env` (git-ignored) and list them, empty, in `.env.example`:

```bash
DATABASE_URL="postgresql://USER@localhost:5432/fern?schema=public"
DIRECT_URL="postgresql://USER@localhost:5432/fern?schema=public"

BETTER_AUTH_SECRET=""      # long random string, see below
BETTER_AUTH_URL="http://localhost:3000"

GOOGLE_CLIENT_ID=""        # optional until step 9
GOOGLE_CLIENT_SECRET=""
```

Generate the secret:

```bash
openssl rand -base64 32
```

Notes:
- `BETTER_AUTH_URL` is the public origin of the app. It is also the only trusted origin. Change it per environment (production URL on Vercel).
- `src/lib/auth.ts` throws at import time if `BETTER_AUTH_SECRET` or `BETTER_AUTH_URL` is missing, so a build without them fails. Set them in every environment.
- Tests read `.env.test`, which must point `DATABASE_URL` at a database whose name ends in `_test` (for example `fern_test`). The test helper refuses to run against anything else.

## 3. Prisma config for Prisma 7

`schema.prisma` has no database URL. The CLI reads it from `prisma.config.ts`:

```ts
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Client generation needs no connection; database commands still need a real URL.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
});
```

The app itself connects through the `pg` driver adapter in `src/lib/db.ts`, using `DATABASE_URL` (the pooled string in production).

## 4. Generate the auth tables

Better Auth's CLI writes the Prisma models for you. Do not hand-write them.

```bash
npx @better-auth/cli generate
```

Merge the output into `prisma/schema.prisma`. It produces four models, mapped to lowercase table names: `User` (`user`), `Session` (`session`), `Account` (`account`) and `Verification` (`verification`), all with string ids. Then add your own relations to `User` (lists, tasks and so on) without editing the generated fields.

Create and apply the migration with the Prisma commands:

```bash
npx prisma migrate dev --name auth_tables
```

Check the generated SQL before applying it. If a table is being dropped and recreated (for example when renaming a stub `User` to `user`), make sure it holds no data you need.

Apply to the test database too:

```bash
set -a && . ./.env.test && set +a
npx prisma migrate deploy
```

## 5. The auth instance: `src/lib/auth.ts`

```ts
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db";
import { provisionUser } from "@/server/provision";

const secret = process.env.BETTER_AUTH_SECRET;
const baseURL = process.env.BETTER_AUTH_URL;
if (!secret || !baseURL) throw new Error("BETTER_AUTH_SECRET and BETTER_AUTH_URL are required");

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

export const auth = betterAuth({
  secret,
  baseURL,
  trustedOrigins: [new URL(baseURL).origin],
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: { enabled: true, minPasswordLength: 8, requireEmailVerification: false },
  socialProviders:
    googleClientId && googleClientSecret
      ? { google: { clientId: googleClientId, clientSecret: googleClientSecret, scope: ["openid", "email", "profile"] } }
      : {},
  account: { accountLinking: { disableImplicitLinking: true } },
  databaseHooks: {
    user: { create: { after: async (user) => { await provisionUser(user.id); } } },
  },
  plugins: [nextCookies()], // keep this last
});
```

What each part is for:
- **`prismaAdapter`**: stores users, sessions and accounts in your own Postgres.
- **`requireEmailVerification: false`**: there is no email provider yet. Anyone can sign up with any address, which is acceptable for a two-person app and should be revisited when email sending exists.
- **Google only when keys exist**: without keys the provider is left out, so email and password still work locally.
- **Scopes `openid email profile`**: basic sign-in only. Gmail and Calendar scopes are requested later through a separate consent step.
- **`disableImplicitLinking: true`**: stops account takeover. Without it, someone could sign up with your email and a password they choose, and your later Google sign-in would be merged into their account. With it, a Google sign-in for an email that already has a password account is rejected. Do not copy another project's `trustedProviders` without reviewing it.
- **`databaseHooks.user.create.after`**: runs `provisionUser`, which creates the new user's `Preference` row and four default lists (idempotently, under a row lock).
- **`nextCookies()`**: lets sign-in from server actions set cookies. It must be the last plugin.

## 6. Route handler: `src/app/api/auth/[...all]/route.ts`

```ts
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

export const { GET, POST } = toNextJsHandler(auth);
```

Do not add `export const runtime = "nodejs"`. With `cacheComponents` enabled, Next.js 16 rejects runtime exports even for `nodejs`; Node.js is already the default. (See `node_modules/next/dist/docs/app/guides/migrating-to-cache-components.md`.)

Smoke test with the dev server running:

```bash
curl -s http://localhost:3000/api/auth/ok
# {"ok":true}
```

## 7. Client: `src/lib/auth-client.ts`

```ts
"use client";

import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
```

Usage in components:

```ts
await authClient.signUp.email({ name, email, password });
await authClient.signIn.email({ email, password });
await authClient.signIn.social({ provider: "google", callbackURL: "/today", errorCallbackURL: "/auth" });
await authClient.signOut();
const { data: session } = authClient.useSession();
```

Calls return `{ data, error }`. Map `error.code` to messages. Codes Fern handles: `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`, `INVALID_EMAIL_OR_PASSWORD`, `PASSWORD_TOO_SHORT`, `INVALID_EMAIL`.

## 8. Protect the app (two layers)

**Layer 1: `src/proxy.ts`** (Next.js 16 calls this `proxy`, formerly `middleware`). It is only an optimistic redirect that checks a cookie exists:

```ts
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) return NextResponse.redirect(new URL("/auth", request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/today/:path*", "/inbox/:path*", "/tasks/:path*", "/calendar/:path*", "/habits/:path*", "/money/:path*"],
};
```

The file sits at `src/proxy.ts`, beside `src/app`. The landing page, About, and `/auth` are not matched, so they stay public and there is no redirect loop.

**Layer 2: `src/server/session.ts`**, the real check:

```ts
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session ? { id: session.user.id, email: session.user.email, name: session.user.name } : null;
});

export async function requireUser(): Promise<SessionUser> {   // pages, layouts, server actions
  const user = await getSessionUser();
  if (!user) redirect("/auth");
  return user;
}

export function unauthorized(): Response {                    // API route handlers
  return Response.json({ error: "unauthorized" }, { status: 401 });
}
```

Rules:
- Every server component, server action and route handler that reads or writes user data calls `requireUser()` (or returns `unauthorized()` in an API route) and uses the returned `id` in every query. The proxy is not enough on its own.
- `cache()` only dedupes within one request. Never cache session state across requests.
- With `cacheComponents`, request-time access sits below `<Suspense>`. Fern's `(app)/layout.tsx` wraps an `AuthGate` component (which calls `requireUser()`) in `Suspense`.
- The layout gate does not re-run on client-side navigation between app pages, so the per-call `requireUser()` rule matters.

## 9. Google sign-in

1. Open the Google Cloud console and create or pick a project.
2. Configure the OAuth consent screen (app name, support email). While the app is in "Testing" mode, only emails you add as test users can sign in with Google, and Google limits Gmail scopes to testing apps with at most 100 listed users.
3. Create credentials: **OAuth client ID**, application type **Web application**.
4. Authorized JavaScript origins: `http://localhost:3000` (add your production origin later).
5. Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google` (add `https://YOUR-DOMAIN/api/auth/callback/google` for production).
6. Copy the client ID and secret into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart the dev server.

Google's console labels change from time to time; the three values that matter are the application type (Web), the origin, and the exact redirect URI path `/api/auth/callback/google`.

If a person signs in with Google using an email that already has a password account, Fern sends them back to `/auth?error=account_not_linked` and shows "An account with this email already exists. Sign in with your password instead."

## 10. Sign-out and cache isolation

Sign-out must also clear the TanStack Query cache so the next person in the same browser never sees the previous person's data:

```ts
await queryClient.cancelQueries();
try { await authClient.signOut(); } finally { queryClient.clear(); }
```

This is `signOutAndClear` in `src/components/query-keys.ts`. Every query key also starts with `[domain, userId, ...]` (`qk.tasks(userId)` and so on), so two users' entries can never collide.

## 11. Test it

Automated:

```bash
npm test          # uses .env.test and the *_test database
npm run lint
npm run build
```

Manual, with the dev server on port 3000:

```bash
B=http://localhost:3000

# signed out: protected page redirects to /auth
curl -s -o /dev/null -w "%{http_code} -> %{redirect_url}\n" $B/today

# sign up (keeps the cookie in a jar)
curl -s -c jar.txt -H "Origin: $B" -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@example.com","password":"correct horse battery"}' \
  $B/api/auth/sign-up/email

# session
curl -s -b jar.txt $B/api/auth/get-session

# sign out, then the protected page redirects again
curl -s -b jar.txt -c jar.txt -H "Origin: $B" -H "Content-Type: application/json" -d '{}' $B/api/auth/sign-out
curl -s -b jar.txt -o /dev/null -w "%{http_code}\n" $B/today
```

Delete any throwaway user you create in your dev database afterwards.

## 12. Deploy on Vercel

- Environment variables, for every environment: `DATABASE_URL` (pooled connection string), `DIRECT_URL` (direct connection string), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (the deployed origin), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
- Add the production redirect URI in the Google console: `https://YOUR-DOMAIN/api/auth/callback/google`.
- Run `npx prisma migrate deploy` against `DIRECT_URL` as a deliberate deploy step. Never run migrations per request.
- Preview deployments get their own URL, so either give previews their own `BETTER_AUTH_URL` and Google redirect URI, or sign in with email and password there. `trustedOrigins` is deliberately narrow (one origin).
- Every environment that builds the app needs the two required variables, or the build fails at import.

## 13. Forgotten passwords

There is no email provider yet, so there is no public "forgot password" flow. Recovery is an owner-only procedure that must:
1. Verify the person is who they say they are.
2. Set the credential through Better Auth's own supported password-reset or admin API (a raw SQL password update is not acceptable: the hash must match Better Auth's configuration).
3. Revoke all of that user's sessions afterwards.

When an email provider is added, enable email verification and a normal reset flow, and revisit the account-linking rules.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `BETTER_AUTH_SECRET and BETTER_AUTH_URL are required` at build or start | Variables missing in that environment. |
| "Continue with Google" says it isn't set up | `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` missing; the provider is omitted when either is empty. |
| `redirect_uri_mismatch` from Google | The redirect URI in the console does not exactly match `BETTER_AUTH_URL` plus `/api/auth/callback/google`. |
| Sign-in request returns a CSRF or "invalid origin" error | The request's `Origin` is not the single trusted origin from `BETTER_AUTH_URL`. |
| Build error about a `runtime` export in the auth route | Remove `export const runtime`; `cacheComponents` rejects it. |
| Build error about blocking routes | Request-time access (`headers()`, `requireUser()`) must sit inside `<Suspense>`. |
| Tests fail with a database guard error | `.env.test` is missing or its `DATABASE_URL` does not end in `_test`. |
| `prisma migrate` fails on a test database after a partial apply | Leftover rows blocked a foreign key. For a throwaway `_test` database, drop and recreate the `public` schema, then run `prisma migrate deploy` again. |

## File map

| File | Purpose |
|---|---|
| `prisma.config.ts` | Prisma 7 CLI datasource (`DIRECT_URL`, then `DATABASE_URL`) |
| `prisma/schema.prisma` | Generated auth models plus app models |
| `src/lib/db.ts` | Prisma client through the `pg` adapter |
| `src/lib/auth.ts` | The Better Auth instance |
| `src/app/api/auth/[...all]/route.ts` | Auth HTTP handler |
| `src/lib/auth-client.ts` | Browser client |
| `src/proxy.ts` | Optimistic redirect for app routes |
| `src/server/session.ts` | `getSessionUser`, `requireUser`, `unauthorized` |
| `src/server/provision.ts` | Creates preferences and default lists for a new user |
| `src/components/query-keys.ts` | Per-user query keys and `signOutAndClear` |
| `src/components/fern/auth/auth-page.tsx` | Sign-in and sign-up UI |
