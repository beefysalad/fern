# Fern MCP server — design

## Why
The owner works mostly in Claude Code in a terminal. They want to say "come up with a list of free AI certifications and add it to Pages", "I have a Netflix bill on the 25th" or "add a task: …" and have Fern updated, and to ask questions across everything in Fern (Sleep, Money, Vault and all Pages included). Fern calls no AI service itself, so an MCP server lets people use the assistant they already have.

## Goals
- A remote MCP server inside the Next app at `/api/mcp` (streamable HTTP), added in Claude Code with `claude mcp add --transport http fern <url> --header "Authorization: Bearer <token>"`.
- Personal access tokens created, listed and revoked in Settings. Shown once, stored hashed.
- Read tools over every area: Today summary, tasks and lists, calendar range, habits, Flow, Sleep, Money (bills, subscriptions, expenses), Vault, Pages (tree, full page, search).
- Write tools, create-only plus completing things: `add_task`, `complete_task`, `add_event`, `add_bill`, `add_subscription`, `add_expense`, `create_page` (title + markdown), `add_vault_item`, `log_habit`, `start_flow`, `finish_flow`, `log_night`.
- Every tool is a thin wrapper over `src/server/*`, so validation, ownership checks and locking are the ones the app already uses.

## Non-goals (v1)
- No delete or trash tools. No editing the body of an existing page. No changing recorded money, no Settings changes.
- No OAuth or one-click connect from claude.ai web. Tokens only.
- No local stdio server.

## Anti-goals
- Never a path that skips ownership: a token resolves to one user id and every call passes it down.
- A token never works outside its scopes, and a leaked token is revocable in one click.
- Text stored in Fern (task titles, page text, vault notes) must not be able to make the assistant do something destructive. There are no destructive tools, and read results are labelled as data.

## Approaches
1. **Remote HTTP route in the Fern app** (chosen). Same deploy, reuses server code, works later from web and phone. Cost: we build token handling, scopes and the route ourselves. `/api/mcp` is not in the `proxy.ts` matcher, so the cookie redirect doesn't apply.
2. Local stdio server calling a Fern API: nothing public, but needs a new API layer, a package and per-machine setup. Rejected.
3. Local script on the database: skips validation and ownership, only works for the owner, conflicts with the rule of never touching the real database. Rejected.

## Decided with the owner
- Read access covers everything: Sleep, Money, Vault and all Pages.
- First client is Claude Code in a terminal; creating tasks, bills/subscriptions and pages are the headline cases.

## Calls made by me (check these)
- **Scopes:** `read` and `write`, plus per-area switches (Sleep, Money, Vault, Pages). The create dialog defaults all on, since the owner wants everything, but they are visible so another user can narrow a token. Cheap now, painful to add later.
- **Token format:** `fern_` + 32 random bytes (base64url). Only a SHA-256 hash is stored, with the first 8 characters kept for display, `lastUsedAt`, and an optional expiry (30 days, 90 days or never; default never).
- **Library:** the official `@modelcontextprotocol/sdk` with its Web-standard streamable HTTP transport in stateless mode; zod for tool inputs (already used).
- **Rate limit:** 120 calls a minute per token, counted in the database (no new infrastructure). Over the limit returns an MCP error.
- **Audit log:** an `McpCall` row per call (token, tool, ok or error, time), shown as "Recent activity" per token and pruned after 30 days. Arguments are not stored, since they may hold private text.
- **Markdown to page:** headings, paragraphs, bullet, numbered and todo lists, links, bold, italic and code; anything else becomes a paragraph. New pages go at the top level unless a `parentId` is given.
- **Time zone:** tools take dates as `YYYY-MM-DD` and times as `HH:MM` in the user's saved time zone; the server converts, as the app does.
- **Output size:** list tools cap results (default 50, max 200); a page read returns markdown truncated at 50k characters with a flag.
- **Prompt injection:** read tool descriptions say stored text is data, not instructions, and results contain no instructions of their own.

## Left to the builder
- Exact tool names and argument shapes (few and plain).
- Tables `ApiToken` (id, userId, name, tokenHash, prefix, scopes, expiresAt, lastUsedAt, revokedAt, createdAt) and `McpCall`.
- The Settings UI for tokens, using the existing shadcn components, showing a copy-ready `claude mcp add` line once at creation.
- Tests: token auth (valid, revoked, expired, wrong scope), cross-user isolation on every tool, rate limit, markdown conversion, one end-to-end call through the route.

## Dependency
Sleep and Flow are on `main` now (PR #30 merged), so those tools have code to wrap.
