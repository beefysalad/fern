# Connect Claude Code to Fern without pasting a token (OAuth)

Status: approach chosen (A: the official Better Auth OAuth provider package). Design below is for review.

## Why

Today a user connects Claude Code by running `claude mcp add ... --header "Authorization: Bearer fern_..."`. The token sits in the command, so it ends up in shell history, screenshots, screen shares and chats. Fern's users are not technical and will not know that is a leak. The owner wants the command to contain nothing secret.

## What the user sees

```
claude mcp add --transport http fern https://<fern>/api/mcp
```

Then in Claude Code `/mcp` → Authenticate. A browser tab opens on Fern (sign in if needed) with a consent page:

```
Claude Code wants to use your Fern
  Access:  (•) Read only   ( ) Read and write
  Areas:   [x] Sleep  [x] Money  [x] Vault  [x] Pages
  Tasks, habits, calendar and flow are always included.
  [ Allow ]  [ Cancel ]
```

After Allow, the tab says "You can go back to Claude Code". Settings → Connections lists the app ("Claude Code", last used, areas, access) with Revoke, beside the existing tokens. Revoking stops it immediately.

## Goals

- No secret ever appears in the command, the URL the user types, or the screen they copy from.
- Same scopes the tokens have today: read-only or read and write, plus the four areas (sleep, money, vault, pages).
- Same safety rails for OAuth callers as for tokens: scope filtering of tools, 120 calls/minute rate limit, audit log (no arguments stored), 30-day audit pruning, revocation that takes effect on the next call.
- Existing `fern_` bearer tokens keep working unchanged (advanced users, scripts).
- Safer defaults for the token form too (see "Small items first").

## Non-goals

- Becoming a general OAuth provider for third parties. Only MCP clients that register themselves dynamically, and only for the MCP resource.
- Sign in to Fern with another account (Fern is the provider, not a consumer; the existing Google sign-in is untouched).
- Per-tool consent, delete tools, or any widening of what an assistant can do. Tool list and tool code do not change.
- A "remember this client" admin console.

## Anti-goals (would make it a failure even if it works)

- A leaked OAuth access token reaching more than the user approved.
- A way for a client to get a token without a signed-in user clicking Allow on Fern's own consent page.
- Breaking existing sign-in (email/password, Google) through the Better Auth upgrade.

## Constraints

- Next.js 16 (breaking changes: read `node_modules/next/dist/docs/` before writing route handlers, the proxy file is `src/proxy.ts`, not `middleware.ts`), React 19, Prisma 7, zod 4, Better Auth 1.7.18 today.
- `@better-auth/oauth-provider` 1.7.30 needs `better-auth ^1.7.30`, `@better-auth/core`, `@better-fetch/fetch 1.3.3`, `better-call ~1.4.5`. Upgrade `better-auth` and `@better-auth/prisma-adapter` to matching 1.7.x and check the exact peer set at install.
- Remote MCP OAuth (MCP authorization spec): the MCP server answers an unauthenticated call with 401 and `WWW-Authenticate: Bearer resource_metadata="<url>"`; clients read protected-resource metadata, then authorization-server metadata, register dynamically, run authorization code + PKCE (S256), and send `resource=<the MCP URL>`. Claude Code implements this client side.
- Public HTTPS address required for a complete end-to-end test. `localhost` works for most of it but proves less.
- Repo rules: never run database commands against the Neon URLs in `.env`; localhost only. No tool attribution in commits or PRs. Never open a PR unless asked. shadcn for controls, not native browser controls.
- Production migrations: `vercel-build` runs `prisma migrate deploy` for production only. Preview deploys need a manual migrate.

## Approaches considered

- **A. Official Better Auth OAuth provider (chosen).** Handles discovery, dynamic client registration, PKCE, codes, refresh, revocation, consent storage. We add the upgrade, tables, consent page, and a bridge so `/api/mcp` accepts its access tokens. Security-critical code stays library-maintained. More moving parts and one new dependency set.
- **B. Small hand-written OAuth server that mints an ordinary `fern_` token.** Less work, one token system, no upgrade; but we own redirect checking, single-use codes and PKCE, and there are no refresh tokens. Rejected: a subtle mistake exposes Sleep, Money and Vault.
- **C. Keep tokens, only harden them.** Does not remove the paste. Kept as the "small items" step, not the answer.

## Design

### Small items first (separate commit, no OAuth)

Token form defaults: expiry 30 days (not Never), Read-only on by default; warning text beside the connect command ("This is a password. Do not paste it into a chat or share a screenshot of it"); the command is copied with the button and not rendered on screen; token list already shows last used and call count, make "last used" prominent. Update `docs/mcp.md`.

### Authorization server (Better Auth plugin)

- Add `oauthProvider` to `src/lib/auth.ts` (before `nextCookies()`, which stays last), with the JWT plugin only if the package requires it (builder: read the package docs; prefer opaque access tokens verified server-side so revocation is immediate, unless the package makes that awkward).
- Prisma migration adding the plugin's tables (clients, access tokens, refresh tokens, consents; generate the schema from the plugin and review it; Better Auth CLI or hand-written to the plugin's schema). No change to existing tables except the audit change below.
- Public well-known routes: `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource` (the latter for the `/api/mcp` resource; the MCP spec also allows the path-suffixed form, serve what Claude Code requests). They must bypass `src/proxy.ts` (which only matches app pages, so nothing to do unless the matcher changes; verify).
- Dynamic client registration enabled, unauthenticated allowed (Claude Code has no account), with abuse limits: restrict `redirect_uris` to `http://localhost:*` / `http://127.0.0.1:*` loopback and the https schemes Claude clients use (builder: confirm from the spec and Claude Code behaviour), cap scopes to Fern's scopes, cap total registrations per hour.
- Scopes (names are ours): `mcp:read`, `mcp:write`, and `area:sleep`, `area:money`, `area:vault`, `area:pages`. The consent page lets the user narrow what the client asked for; granted scope is what is stored.
- PKCE S256 required. Access token lifetime 1 hour, refresh token lifetime 30 days (rotating), both revocable. Codes single use, short lived.

### Consent page

A page at `/oauth/consent` (inside Fern's styling, shadcn controls: a toggle for read/write, switches for the four areas, Allow and Cancel buttons). Requires a session (the plugin redirects unauthenticated users to `/auth?next=...`, which already round-trips through `safeNext`; check that the oauth query string survives). Shows the client name and where it will redirect. Never auto-approves.

### The bridge in `/api/mcp`

`authenticateToken` today takes a bearer and returns `TokenAuth { tokenId, userId, canWrite, areas }`. Generalise to: if the bearer starts with `fern_`, current path; otherwise verify as an OAuth access token (plugin verification) and map granted scopes to `canWrite` and `areas`. Result is one `McpAuth` the rest of the route, tool filtering, rate limit and audit already consume.

Audit and rate limit key off `ApiToken.id` (`McpCall.tokenId` has a foreign key). Fix, builder to choose the simplest sound way: add a nullable `oauthClientId`/`oauthTokenId` to `McpCall` and make `tokenId` nullable, with a CHECK that exactly one is set; rate limit keys on whichever is set. Pruning, advisory lock keys and the `recentCalls` view follow.

401 responses add `resource_metadata` to `WWW-Authenticate` so Claude Code can start the flow. Expired or revoked OAuth tokens give 401 the same way.

### Settings

"Connect an assistant" gains an "Apps" list above or beside tokens: client name, access (Read only / Read and write), areas, last used, Revoke (shadcn alert dialog, same as tokens). Revoke deletes consent and tokens for that client for this user. The connect instructions lead with the OAuth command; the token flow moves under "Use a token instead (advanced)".

### Docs

`docs/mcp.md`: lead with the OAuth command, keep the token section, add the production migration note.

## Testing

- Unit/integration against `fern_test`: scope mapping; both bearer kinds reach the same tools; read-only OAuth grant cannot call write tools; revoked/expired OAuth token → 401; rate limit and audit rows for OAuth callers; `fern_` tokens unchanged (existing MCP tests stay green).
- Auth regression: email/password sign-up and sign-in, Google sign-in config, session, password reset still work after the upgrade (existing auth tests plus a browser run).
- End to end: real `claude mcp add` with no header, the browser consent, a tool call, revoke from Settings, call fails. Against a public HTTPS deploy if possible; otherwise localhost with the limits stated.

## Risks

- The Better Auth upgrade touches sign-in for the whole app. Keep it its own first task, with the existing suite plus a manual sign-in pass.
- Unverified until built: that Claude Code's OAuth client works end to end against the plugin's metadata and dynamic registration, the exact option names of the plugin, and whether it needs the JWT plugin.
- Dynamic registration is an open door by design; limits above are the mitigation.

## Left to the builder

Option names and plugin schema details, token format (opaque vs JWT) subject to immediate-revocation requirement, exact `McpCall` migration shape, the precise well-known paths Claude Code requests, loopback redirect rules, consent page markup.

## Calls made after the builder check (the owner can overrule)

- **Rate limit, audit and "last used" key on (user, OAuth client), not on the access token.** Tokens rotate hourly, so keying on them would reset the 120/min budget on every refresh. `McpCall` gets a nullable `oauthGrantId` (one row per user+client consent) beside the now-nullable `tokenId`, with a CHECK that exactly one is set. Pruning and the advisory-lock key follow whichever is set.
- **Revocation is checked on every call.** A per-call database lookup of the grant is acceptable (one indexed read, same cost class as the `ApiToken` lookup today). If the plugin issues only JWTs, we still verify the signature and then look the grant up; a 1 hour lifetime is the backstop. Revoking deletes the grant, so the next call gets 401.
- **Granted scope is enforced server side.** The scope stored on the grant is the one the user approved on our consent page. A refresh can never widen it. No area scopes granted means no area tools (not all of them); tasks, habits, calendar and flow tools are always available, as for tokens today.
- **The public origin is `BETTER_AUTH_URL`** (already required at startup). Metadata, `resource=` and `resource_metadata` are built from it. If the app is deployed behind a proxy that changes the host, that env var is the single place to fix.
- **The small items ship first as their own commit, before any OAuth work.** New defaults apply to new tokens only; existing tokens are untouched.
