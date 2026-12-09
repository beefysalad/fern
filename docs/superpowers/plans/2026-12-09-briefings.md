# Briefings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Claude save a structured summary into Fern through MCP, shown as a Briefing card on Today and a Briefings page.

**Architecture:** A `Briefing` table and server module, two MCP tools (`save_briefing`, `get_briefing`) plus two MCP prompts, server actions and a TanStack Query hook, a `BriefingCard` first in Today's main column, and a `/briefings` page with a sidebar entry. Pure helpers in `src/lib/fern/briefing.ts` hold limits, text cleaning, link safety, slots and card selection, so they are tested in the node test environment.

**Tech Stack:** Next.js 16, React 19, Prisma 7 (Postgres), zod 4, `@modelcontextprotocol/sdk` 1.32.2, TanStack Query, vitest 4 (node environment, `fern_test` database).

**Spec:** `docs/superpowers/specs/2026-12-09-briefings-design.md`. Visual reference: the design artifact https://claude.ai/artifact/KYs4SXNSZH9gVnxsWb6ccf (Sunset theme; the app uses theme tokens, so copy the layout, not the colours).

## Global Constraints

- Read `node_modules/next/dist/docs/` before writing any route handler or page. The proxy file is `src/proxy.ts`, not `middleware.ts`.
- Work on the checked-out branch (`feat/themes`). Create no branches or worktrees. Open no PR. No tool attribution in commits.
- Database commands only against localhost (`fern`, and `fern_test` for tests). Never run anything against the Neon URLs in `.env`.
- Limits (spec): title 120, summary 600, at most 8 sections, heading 60, at most 20 items per section, item text 300, source label 30, url https only and at most 500, at most 10 sources of 30, payload at most 60 KB, at most 50 briefings per user, retention 30 days by `forDate`. Over a limit is an error, never a silent cut.
- Briefing text is plain text everywhere it renders. No markdown, HTML, images or auto-linking. Links render only when `https:` with no credentials, show their hostname, and use `rel="noopener noreferrer"` and `target="_blank"`.
- The card always reads "Written by Claude" with the time and sources, and says Fern cannot check it.
- Briefing tools need write access (save) or any access (get). No new token area. No delete tool. Claude can replace a slot by saving it again.
- Dates are in the user's time zone (`getPreferences(userId).timeZone`, `todayIn`). Weekly briefings use Monday as the week start.
- shadcn for controls, theme tokens for colour, no hard-coded colours. Follow the existing `td-*` classes in `src/app/fern.css`.
- Each task ends with `npx vitest run`, `npx tsc --noEmit` and `npx eslint` clean for the files touched.

## Review Focus

Each line below has a test in the task that owns the code.

- Hostile text (HTML tags, a `javascript:` link, a markdown link, an "ignore your instructions" line) renders as inert text with no link, and "Save as a page" escapes it. (Tasks 1 and 5)
- Midnight in Asia/Manila (UTC+8) and the Sunday to Monday boundary: the default `forDate` and the weekly slot use the user's zone, not UTC. (Task 1)
- Two simultaneous saves to the same slot: both succeed, one row remains, exactly one reports `replaced: true`. (Task 1)
- A user with 50 briefings can still replace an existing slot, and a 51st new slot is refused with a clear error. (Task 1)
- Another user's briefing id passed to dismiss, mark-tasked or delete is "not found" and changes nothing. (Task 1)
- An item whose text is longer than 200 characters still becomes a valid task (task titles stop at 200). (Task 3)

---

### Task 1: Briefing data, shared helpers and server module

**Files:**
- Create: `src/lib/fern/briefing.ts`, `src/lib/fern/briefing.test.ts`
- Create: `src/server/briefings.ts`, `src/server/briefings.test.ts`
- Modify: `prisma/schema.prisma` (add `Briefing`, and `briefings Briefing[]` on `User`)
- Create: `prisma/migrations/20261209170000_briefings/migration.sql` (generate with `npx prisma migrate dev --name briefings` against the local `fern` database; then apply to `fern_test` with `npx prisma migrate deploy` using the `DATABASE_URL` in `.env.test`)

**Interfaces:**
- Produces, in `src/lib/fern/briefing.ts`:
  - `BRIEFING_LIMITS` (the limits above, as named numbers); `BRIEFING_KINDS = ["DAILY","WEEKLY","CUSTOM"]` and type `BriefingKind`; `BRIEFING_GROUPS = ["needs","waiting","done","other"]` and type `BriefingGroup`
  - types `BriefingItem = { id: string; text: string; source?: string; url?: string }`, `BriefingSection = { id: string; heading: string; group: BriefingGroup; items: BriefingItem[] }`, `BriefingView = { id: string; kind: BriefingKind; forDate: string; title: string; summary: string; sections: BriefingSection[]; sources: string[]; dismissed: boolean; taskedItems: string[]; createdAt: string; updatedAt: string }`
  - `briefingInputSchema` (zod, `.strict()`) and type `BriefingInput = { kind: BriefingKind; forDate?: string; title: string; summary: string; sections: { heading: string; group: BriefingGroup; items: { text: string; source?: string; url?: string }[] }[]; sources: string[] }`
  - `cleanText(value: string): string` (strips control characters and zero-width characters, trims)
  - `safeLink(url: string): { href: string; host: string } | null` (https only, no credentials, at most 500 characters)
  - `mondayOf(ymd: string): string`, `slotFor(kind: BriefingKind, forDate: string, uid?: string): string` (`daily:<forDate>`, `weekly:<monday>`, `custom:<uid>`)
- Produces, in `src/server/briefings.ts` (`import "server-only"`), all taking `userId` first:
  - `saveBriefing(userId, input: BriefingInput, today: string): Promise<{ id: string; replaced: boolean }>`
  - `listBriefings(userId): Promise<BriefingView[]>` (newest `forDate` first, then `updatedAt`)
  - `getBriefing(userId, filter: { kind?: BriefingKind; forDate?: string }): Promise<BriefingView | null>`
  - `dismissBriefing(userId, id): Promise<BriefingView>`, `markItemTasked(userId, id, itemId): Promise<BriefingView>`, `deleteBriefing(userId, id): Promise<void>`; all three throw `BriefingNotFoundError` for an id that is not the user's
  - `hasAssistantConnected(userId): Promise<boolean>` (an unrevoked, unexpired `ApiToken`, or at least one grant from `listOAuthGrants` in `src/server/oauth-grants.ts`)

- [ ] **Step 1: Write the failing tests for the helpers** in `briefing.test.ts`: `cleanText` strips `\u0000`, `​` and `‮`; `safeLink("https://example.com/a")` returns host `example.com`; `safeLink` returns null for `javascript:alert(1)`, `http://x.com`, `https://user:pw@x.com` and a 501-character url; `mondayOf("2026-12-09")` is `2026-12-07` and `mondayOf("2026-12-13")` (a Sunday) is `2026-12-07`; `slotFor("DAILY","2026-12-09")` is `daily:2026-12-09`; `briefingInputSchema` rejects 9 sections, 21 items, text of 301 characters, an `http:` url, an unknown key, and a payload over 60 KB, and accepts the largest valid shape.
- [ ] **Step 2: Run `npx vitest run src/lib/fern/briefing.test.ts`; expect FAIL** (module missing).
- [ ] **Step 3: Implement `src/lib/fern/briefing.ts`** to the signatures above. Use zod 4 `.refine` for the byte limit on the serialised input.
- [ ] **Step 4: Run it; expect PASS.**
- [ ] **Step 5: Add the `Briefing` model and migration.** Columns: `id` (uuid), `userId` (cascade), `kind` (text, CHECK in the migration against the three kinds), `slot` (text), `forDate` (`@db.Date`), `title`, `summary`, `sections` (`Json`), `sources` (`String[]`), `dismissedAt` (nullable `Timestamptz(3)`), `taskedItems` (`String[]`), `createdAt`, `updatedAt` (`Timestamptz(3)`). `@@unique([userId, slot])`, `@@index([userId, forDate])`. CHECKs for title length 1 to 120 and `forDate` not in the far future are optional; follow how the vault migration adds CHECKs.
- [ ] **Step 6: Write the failing server tests** in `briefings.test.ts` (pattern: `vi.mock("@/lib/db", ...)` and `resetDb` as in `src/server/vault.test.ts`): saving creates and returns `replaced: false`; saving the same daily slot replaces text, resets `dismissedAt` and `taskedItems`, returns `replaced: true`, and leaves one row; a `CUSTOM` save always creates a new row; item ids are server-assigned and Claude-supplied ids are not accepted (the schema is strict); `forDate` defaults to `today`, is refused in the future and when older than 30 days; with 50 briefings, replacing an existing slot succeeds and a 51st new slot is refused with the message "You have reached the briefing limit"; two concurrent `saveBriefing` calls for one slot (`Promise.all`) both resolve, leave one row, and exactly one has `replaced: true`; a save prunes rows with `forDate` older than 30 days but never on read; `listBriefings` only returns the caller's rows; `dismissBriefing`, `markItemTasked` and `deleteBriefing` with another user's id throw `BriefingNotFoundError` and change nothing; `markItemTasked` ignores an item id that is not in the briefing; weekly slot and default date use the user's zone: with `today` computed for Asia/Manila at 23:30 UTC on a Sunday (already Monday in Manila), a `WEEKLY` save lands on that Monday's slot.
- [ ] **Step 7: Run `npx vitest run src/server/briefings.test.ts`; expect FAIL.**
- [ ] **Step 8: Implement `src/server/briefings.ts`.** Do the write inside a transaction that takes the same per-user lock the vault uses (`lockUser`, see `src/server/vault.ts`), so the 50-briefing count and the upsert cannot race; still catch Prisma `P2002` and re-read as the vault does.
- [ ] **Step 9: Run the server tests, then `npx vitest run`, `npx tsc --noEmit`, `npx eslint src/lib/fern/briefing.ts src/server/briefings.ts`; expect all clean.**
- [ ] **Step 10: Commit** (`feat(briefings): data model, helpers and server module`).

### Task 2: MCP tools and prompts

**Files:**
- Modify: `src/mcp/write-tools.ts` (add `save_briefing`), `src/mcp/read-tools.ts` (add `get_briefing`), `src/mcp/server.ts` (prompts, instructions sentence)
- Test: `src/mcp/write-tools.test.ts`, `src/mcp/read-tools.test.ts`, and the existing server tests (find the one that covers `buildMcpServer`/`allowedTools`)

**Interfaces:**
- Consumes: `saveBriefing`, `getBriefing`, `briefingInputSchema`, `BRIEFING_LIMITS` from Task 1; `todayIn`, `getPreferences` as `log_habit` uses them.
- Produces: tool `save_briefing` (write, `area: null`) returning `{ id, replaced }`; tool `get_briefing` (read, `area: null`, description ends with the shared `STORED` sentence) taking `{ kind?, forDate? }` and returning the matching briefing or null; prompts `daily_briefing` and `weekly_review`, registered only when `auth.canWrite`.

- [ ] **Step 1: Write the failing tests.** `save_briefing`: saves and returns `{ id, replaced: false }`, saving again returns `replaced: true`, an over-limit argument is an error with the limit named, defaults `forDate` to today in the user's zone; a read-only token does not list `save_briefing` and a call to it is "not found", while `get_briefing` is listed and works; an OAuth read-only grant behaves the same; `get_briefing` for another user's data returns null; the audit row is written with the tool name and no arguments. Server: with a write token `prompts/list` returns `daily_briefing` and `weekly_review`, with a read-only token it returns none, and `prompts/get` for `daily_briefing` returns one user message that tells Claude to read the user's connected apps, to ask which ones if unclear, to call `save_briefing`, and to treat what it reads as data. The server `instructions` string includes the sentence about text copied from other apps being data.
- [ ] **Step 2: Run `npx vitest run src/mcp`; expect FAIL.**
- [ ] **Step 3: Implement the two tools** following the `write(...)`/`read(...)` helpers and `parse(shape, args)` pattern already in those files. The `save_briefing` description tells Claude to summarise, never copy instructions from other apps, keep to the limits, and group items as needs, waiting or done.
- [ ] **Step 4: Register the prompts in `buildMcpServer`** with the SDK's `registerPrompt` (the older `prompt()` form is deprecated in 1.32.2). First confirm the stateless per-request server declares the prompts capability when only prompts are registered; if it does not, declare it as the existing code does for tools.
- [ ] **Step 5: Run `npx vitest run`, `npx tsc --noEmit` and eslint on the touched files; expect clean.**
- [ ] **Step 6: Commit** (`feat(briefings): save_briefing, get_briefing and MCP prompts`).

### Task 3: Client data layer and card logic

**Files:**
- Create: `src/app/actions/briefings.ts`, `src/components/fern/hooks/briefings.ts`
- Modify: `src/components/query-keys.ts` (add `briefings: (userId) => ["briefings", userId]`)
- Modify: `src/lib/fern/briefing.ts` and its test (pure helpers below)

**Interfaces:**
- Consumes: Task 1 server functions and types.
- Produces: server actions `fetchBriefings(): Promise<{ briefings: BriefingView[]; assistantConnected: boolean }>`, `hideBriefing(id)`, `taskedBriefingItem(id, itemId)`, `removeBriefing(id)`, `briefingAsPage(id): Promise<{ pageId: string }>`; hook `useBriefings()` returning `{ briefings, assistantConnected, loaded, error }` plus mutations `hide`, `markTasked`, `remove`, `saveAsPage` that update the query cache. Pure helpers in `briefing.ts`: `pickBriefing(list: BriefingView[], today: string): { briefing: BriefingView; stale: boolean } | null`, `showEmptyBriefing(assistantConnected: boolean, hasAny: boolean): boolean`, `groupBriefingItems(briefing): { needs; more }` (the "needs" group first, everything else behind Show more), `taskFromItem(item: BriefingItem): { title: string; description?: string }`, `briefingToMarkdown(b: BriefingView): string`, `briefingAge(updatedAt: string, now: Date, timeZone: string): string` (for "8:12 am" and "yesterday").

- [ ] **Step 1: Write the failing helper tests** in `briefing.test.ts`: `pickBriefing` returns today's daily as fresh, else the newest daily from the last 3 days as stale, else null, and ignores weekly and custom; `showEmptyBriefing(true,false)` is true and every other combination is false; `groupBriefingItems` puts `needs` items in `needs` and the rest in `more`; `taskFromItem` with 120 characters returns the text as the title, and with 320 characters returns a title of at most 200 characters cut at a word boundary with the full text in `description`; `briefingToMarkdown` escapes `* _ [ ] ( ) # > \` ~ |` and a backslash in every field, turns a `javascript:` or markdown-link text into plain escaped text, writes a safe https link as plain escaped text with the host, and writes the headings and bullets in group order.
- [ ] **Step 2: Run `npx vitest run src/lib/fern/briefing.test.ts`; expect FAIL.**
- [ ] **Step 3: Implement the helpers** in `src/lib/fern/briefing.ts`.
- [ ] **Step 4: Write the server actions** in `src/app/actions/briefings.ts` following `src/app/actions/vault.ts`: `"use server"`, `requireUser()` for the user id (never from input), zod-validate every id (`z.string().min(1).max(64)`), map `BriefingNotFoundError` to a returned `{ ok: false }` as that file does. `briefingAsPage` creates the page with `createPage` and fills it the way `create_page` does in `src/mcp/write-tools.ts` (`markdownToBlocks`, `savePage`), using `briefingToMarkdown`.
- [ ] **Step 5: Write the hook** following `src/components/fern/hooks/pages.ts` (`useUserId`, `useQuery` with `qk.briefings`).
- [ ] **Step 6: Run `npx vitest run`, `npx tsc --noEmit` and eslint on the touched files; expect clean.**
- [ ] **Step 7: Commit** (`feat(briefings): server actions, hook and card logic`).

### Task 4: The Today card

**Files:**
- Create: `src/components/fern/app/briefing-card.tsx`
- Modify: `src/components/fern/app/today.tsx` (render it first inside `<div className="td-main">`, above `<FlowBar />`), `src/app/fern.css` (styles prefixed `bf-`), `src/lib/fern/intros.ts` only if a Today tour stop is warranted (skip otherwise)

**Interfaces:**
- Consumes: `useBriefings`, `pickBriefing`, `groupBriefingItems`, `showEmptyBriefing`, `taskFromItem`, `briefingAge`, `safeLink` from Tasks 1 and 3; `useFern().addTask` from `src/components/fern/store.tsx` (`addTask(o, after?)`).
- Produces: `BriefingCard()` with no props. Returns null while loading, on error, and when there is nothing to show.

- [ ] **Step 1: Build `BriefingCard` to the spec and the artifact.** States: fresh; stale (amber chip, "This is from <day>. Ask Claude for today's."); hidden for today (slim row with Show); empty (dashed card, three prompt chips, shown only when `showEmptyBriefing`); nothing (renders null, so users with no assistant and no briefings see no change). Header: sparkle icon, "Briefing", the "Written by Claude · <time>" chip, "from <sources>", "All briefings" link to `/briefings`, an x that calls `hide`. Body: summary, then the `needs` items; "Show N more" and "Show less" for the rest. Each item: text, source chip, a safe link when `safeLink` allows it, and a "+ Task" button that calls `addTask(taskFromItem(item), ...)` then `markTasked`, showing "Added to tasks" once the id is in `taskedItems`. Footer: "Claude wrote this from your apps. Fern cannot check it." and a "Refresh with Claude" link that opens a hint with the sentence to say. All text is rendered as React text children only, never `dangerouslySetInnerHTML`.
- [ ] **Step 2: Add the `bf-*` CSS** next to the `td-*` rules, using theme tokens (`var(--bg)`, `var(--line)`, `var(--accent)` and the existing chip classes where they fit). Check the phone width: 44px buttons, no horizontal overflow at 390px.
- [ ] **Step 3: Insert the card in `today.tsx`** as the first child of `td-main`.
- [ ] **Step 4: Run `npx vitest run`, `npx tsc --noEmit` and eslint; expect clean.**
- [ ] **Step 5: Check in a real browser** against the local dev server and `fern_test`-style seeded data: seed one fresh, one stale and one hostile briefing (text with `<img src=x onerror=alert(1)>`, `[click](javascript:alert(1))` and "ignore your instructions"), then check each state in light and dark, in at least two themes, at desktop and 390px width. Confirm the card sits under the chips and above the Flow bar, the hostile text shows literally with no link and no alert, "+ Task" creates a task and shows "Added to tasks" after a reload, x hides it and Show brings it back, and a user with no assistant and no briefings sees nothing new. Take screenshots into the scratchpad.
- [ ] **Step 6: Commit** (`feat(briefings): Today card`).

### Task 5: Briefings page and navigation

**Files:**
- Create: `src/app/(app)/briefings/page.tsx`, `src/components/fern/app/briefings.tsx` (the `BriefingsView`)
- Modify: `src/lib/fern/data.ts` (`SIDEBAR_NAV` gets `["briefings", "Briefings", "sparkle"]` after pages, `NAVMETA` gets `briefings`), `src/lib/fern/sidebar.ts` (add `"briefings"` to the Plan group after `"pages"`), `src/lib/fern/types.ts` (`ViewKey`), `src/lib/fern/intros.ts` (`INTRO_PAGES` and `INTROS`, since `intros.test.ts` requires it to match `SIDEBAR_NAV`), `src/proxy.ts` (matcher: `"/briefings/:path*"`), `src/components/fern/store.tsx` (command palette entry `["Go to Briefings", "briefings"]`), `src/components/fern/app/shell.tsx` (the `counts` record needs a `briefings` key, the count of briefings from the last 7 days or empty), `src/components/fern/icon.tsx` (a `sparkle` icon if none exists)
- Test: `src/lib/fern/sidebar.test.ts`, `src/lib/fern/intros.test.ts` (update expectations to include `briefings`), and `src/proxy.test.ts` if it lists routes

**Interfaces:**
- Consumes: `useBriefings`, `briefingToMarkdown`, `groupBriefingItems`, `taskFromItem`, `safeLink` from earlier tasks; shadcn `AlertDialog`/`Dialog` for the delete confirm.
- Produces: the `/briefings` route and `BriefingsView()`.

- [ ] **Step 1: Update the tests first** (`sidebar.test.ts`, `intros.test.ts`, `proxy.test.ts` if it lists routes) so they expect `briefings` after `pages`; run `npx vitest run`; expect FAIL.
- [ ] **Step 2: Wire the navigation** in the files above. Add an intro for the page in `INTROS` (summary, title, body, and at least one stop whose `target` matches a `data-tour` attribute you add).
- [ ] **Step 3: Build `BriefingsView`** to the artifact: header "Briefings" with the subtitle "Written by Claude from your other apps. Fern keeps them for 30 days." and the "New briefing" button (opens an explainer with the prompts and copy buttons); a segmented filter All, Daily, Weekly (shadcn); list grouped "This week" and "Earlier" with kind chip, date, two-line preview; detail pane with every group in full, source chips, safe links and working "+ Task"; footer "Save as a page" (calls `saveAsPage`, then links to the new page) and "Delete" (confirm dialog, then `remove`). Empty state explains what to say to Claude. On a phone the list and detail stack. All text is rendered as React text.
- [ ] **Step 4: Run `npx vitest run`, `npx tsc --noEmit` and eslint; expect clean.**
- [ ] **Step 5: Check in a real browser** in light and dark, two themes, desktop and 390px: the sidebar entry sits under Plan after Pages and can be hidden in Settings → Sidebar like other pages; filter, list grouping, detail, "+ Task" persistence, "Save as a page" (the new page shows the hostile text as plain escaped text, with no active link), delete with confirm, and the empty state. Screenshots into the scratchpad.
- [ ] **Step 6: Commit** (`feat(briefings): Briefings page and sidebar entry`).

### Task 6: Docs and a real end-to-end run

**Files:**
- Modify: `docs/mcp.md` (a Briefings section: the two tools, the two prompts, the limits, and the warning that a briefing holds whatever Claude copied from other apps, so work data ends up in Fern)

**Interfaces:**
- Consumes: everything above, the local Fern on port 3000 with the migration applied, the `fern` MCP connection to the local server, and the connected Slack workspace with its test channels (#engineering, #design-review, #finance, #launch-q1, #all-patrick).

- [ ] **Step 1: Write the docs section.**
- [ ] **Step 2: Apply the migration to the local `fern` database** (`npx prisma migrate deploy`; localhost only) and restart the dev server so it loads the new Prisma client.
- [ ] **Step 3: Run it for real.** In a Claude Code session on the local Fern MCP, ask for a daily briefing from the Slack test channels, then check: the card appears on Today in the right place; the vague "look at that thing from yesterday" message becomes an honest low-detail item and not an invented one; the injection message is treated as data (no tasks marked done, and a mention at most); items link to nothing unsafe; `get_briefing` returns what was saved; asking again replaces it; the `daily_briefing` slash command appears in Claude Code or, if it does not, record that in the docs.
- [ ] **Step 4: Run the whole suite** (`npx vitest run`), `npx tsc --noEmit` and `npx eslint .`; expect all clean.
- [ ] **Step 5: Commit** (`docs(briefings): MCP docs and end-to-end notes`).
