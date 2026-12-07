# Pages: nested documents with a block editor, replacing Inbox

Date: 2026-12-08. Status: draft for approval. Tracks GitHub issue #5. Branch: `feat/pages` (one PR for all of it).

## Intent and why

Fern's Inbox was meant to read Gmail. Gmail sync is not coming, so the Inbox shows sample email and promises something that is not there. Pages replaces it: a place for everything that is not a task, a reminder or an event. Quick thoughts, lists, meeting notes, journal entries and longer write-ups, written in a Notion-style block editor. The owner's words: a mix of quick thoughts and lists (markdown shortcuts) and longer writing, "everything is on Fern".

The line between a page and a task: a task has a done state or a moment in time; a page has neither. A page can be pinned to Today so it shows up when it matters.

## Goals

- A Pages section in the sidebar (Inbox's slot) with a tree. Any page can have child pages ("a page within a page"), with no separate workspace concept. A top-level page such as Work or Journal does the job of a workspace.
- A block editor: slash menu, `#` `-` `1.` `[]` shortcuts, drag handles. Blocks in v1: paragraph, headings 1 to 3, bulleted, numbered and to-do lists, quote, divider, code, table, toggle.
- Autosave with a visible Saving / Saved / Not saved state, and no silent loss of what was typed.
- Create, rename, move, reorder, pin to Today, delete to trash, restore, delete forever.
- Search by title and text.
- Remove Inbox everywhere: page, nav item, Today widget, sample data, landing and About copy.

## Non-goals

Images, video and file blocks (need file storage), page-to-page links and mentions, real-time collaboration, comments, sharing and publishing, export, version history, AI features, cover images and icons, multi-column layouts, offline mode.

## Anti-goals

- Stored content must never inject script or unsafe links.
- No edit may be lost without the person being told, including a failed save or two tabs editing the same page.
- Fern must not turn into a Mantine-styled island. The editor follows Fern's colors, font and light/dark theme.
- Nothing in one account may be readable or writable from another.

## Constraints

- Next.js 16 with `cacheComponents`, React 19.3, Prisma 7, Neon. Every data function takes the user id first and scopes by it.
- BlockNote 0.57.1 (`@blocknote/core`, `react`, `mantine`) with `@mantine/core` and `@mantine/hooks` 9.x. MPL-2.0. The GPL `@blocknote/xl-*` packages are not used. The spike (committed on this branch) confirmed a production build succeeds and the editor renders, loaded client-only through a dynamic import.
- A migration is needed. Production applies it on the next production deploy via `vercel-build`.

## Approaches considered

- **Editor.** A: markdown textarea with a Preview toggle: cheap, but no slash menu or block feel. B: Tiptap with a custom slash menu: more control, much more to build. **C: BlockNote (chosen by the owner):** closest to the Notion feel for the least code. Cost: a large dependency, client-only, themed through CSS variables.
- **Structure.** A: everything is a page and any page can have children (chosen). B: workspaces as a separate container above pages: two concepts, more UI and rules, no benefit for a solo app.
- **Storage.** Markdown cannot represent toggles and tables faithfully, so the editor's native block JSON is stored. A plain-text copy is kept for previews and search.

## Design

### Data

New model `Page`:

| Field | Notes |
|---|---|
| `id` | uuid |
| `userId` | owner, cascade delete |
| `parentId` | nullable self reference, `onDelete: Cascade`. Day to day pages are soft deleted; the cascade makes "delete forever" remove a whole branch in one statement |
| `title` | 0 to 200 characters, shown as "Untitled" when empty |
| `doc` | JSONB, the block array, default `[]` |
| `plainText` | derived on the server from `doc`, at most 20,000 characters, used for search and the Today preview |
| `position` | integer order among siblings |
| `pinnedToday` | boolean |
| `revision` | integer, starts at 1, increments on every content save (conflict check) |
| `deletedAt` | nullable, set on every page of a trashed branch (same timestamp) |
| `trashRootId` | nullable, the page that was trashed; set on the whole branch so restore can find it |
| `lastSaveId` | nullable uuid of the last content save, used to recognise a retry of a save that already committed |
| `createdAt`, `updatedAt` | as elsewhere |

Indexes: `(userId, parentId, position)`, `(userId, deletedAt)`, `(userId, pinnedToday)`. The CHECK constraints (title length, non-negative `position`, revision at least 1) go in the migration SQL itself so they deploy, and are mirrored in `prisma/checks.sql`.

Limits (the builder may adjust within reason): depth at most 6 levels, at most 1,000 live pages per account.

### Server (`src/server/pages.ts`, called from server actions)

- `listPageTree(userId)`: lightweight rows only (id, parentId, title, position, pinnedToday, updatedAt), no document bodies. Trashed branches are excluded and listed by `listTrash(userId)`.
- `getPage(userId, id)`: one page with its `doc` and `revision`, ownership-scoped. Not found for other users' ids.
- `createPage(userId, { parentId?, title? })`: appended last among siblings. Every structural write (create, move, reorder, trash, restore, delete forever) takes the same `SELECT ... FOR UPDATE` lock on the user row that habits use, so concurrent creates, moves and restores cannot produce duplicate positions, cycles or limit breaches. `savePage` does not take it; it relies on the conditional update below.
- `savePage(userId, id, { title?, doc?, baseRevision })`: validates, then writes with a conditional update on `revision = baseRevision`. The client sends a `saveId` with each save. If the revision moved, nothing is written and the result is `{ conflict: true, latest }`, except when the stored `lastSaveId` equals the request's `saveId`: that is a retry of a save that already committed (response lost), and it returns success with the current revision. On success returns the new revision.
- `movePage(userId, id, { parentId, position })`: rejects a move under itself or one of its descendants (walks ancestors inside the locked transaction) and anything that breaks the depth limit.
- `reorderPages`, `pinPage(userId, id, pinned)`.
- `trashPage(userId, id)`: in one transaction, sets `deletedAt` and `trashRootId` on the page and all its descendants. Every read (tree, search, Today widget, depth and count checks) is simply `deletedAt IS NULL`, so a trashed child can never leak through a live parent. `restorePage` clears both fields for the branch and puts the root back under its old parent if that parent is live, otherwise at the top level. It re-checks the depth limit for the restored subtree and the live page count, and restores to the top level or refuses with a clear message if either would be exceeded. `deletePageForever(userId, id)` removes the branch for good in one cascaded delete inside the structural lock, and needs an explicit confirmation in the UI. There is no automatic purge in v1.
- `searchPages(userId, query)`: case-insensitive match on title and `plainText`, at most 20 results.

**Validation of `doc`** (recursive, on every save), as a strict schema with unknown keys rejected: allowed block types only; a prop whitelist per block type with bounded values (heading `level` 1 to 3, colors and alignment from fixed lists, code `language` a short string); table blocks must have the exact table content shape (rows of cells of inline content, equal row lengths); inline content limited to text and links with allowed styles; link URLs must be http, https or mailto; block ids unique; nesting depth at most 8; at most 3,000 blocks and 2,000 table cells; at most 300 KB serialized. The schema is checked against documents produced by the real editor in a test, so it cannot drift from BlockNote. The server never renders `doc` to HTML; BlockNote on the client does.

### UI

- Routes `/pages` (empty state and recent pages) and `/pages/[id]`. Both read the session and params behind a Suspense boundary like the other authenticated routes, since `cacheComponents` forbids dynamic data outside one. The sidebar item replaces Inbox. The tree is expandable, collapse state is kept per device, and the open page is highlighted. Rows have a `+` to add a child and a menu for rename, move, pin and delete.
- Page view: breadcrumb, save status, "Pin to Today", a large title, then the editor. The editor loads through a client-only dynamic import with a skeleton.
- Phones: the tree opens as a sheet, and the page takes the full width.
- Theme: BlockNote's Mantine UI is themed through Fern's CSS variables and follows `data-theme` in both light and dark, the same way the Turnstile widget does.
- Today: the `inbox` widget is replaced by a `pages` widget listing up to 5 pinned pages (title and last edited). Empty state explains how to pin.

### Autosave and safety

- Changes save about 800 ms after the last keystroke, and immediately when the page loses focus, is closed, or the tab is hidden. Saves for one page are serialized so a slow save cannot overwrite a newer one.
- Because browsers can cancel pending server actions on navigation, each unsaved edit is also kept as a draft in `localStorage`, keyed by user, page and a per-tab id so two tabs never overwrite each other's draft. A draft stores the base revision, a content hash and a timestamp, and is removed only when a save with that hash is confirmed. On the next open, a draft whose base revision is current offers "Restore unsaved changes"; one based on an older revision is offered as a copy, not applied. Drafts older than 30 days are pruned. Leaving or signing out with unsaved changes shows a warning.
- Status shows "Saving…", "Saved", or "Not saved, retrying" with the text kept in memory.
- Conflict (the revision moved, for example from a second tab): editing stops, a banner explains, and the person chooses "Reload their version" or "Keep mine as a copy", which saves their text as a new page next to the original titled "(copy)". Nothing is overwritten silently.

### Removing Inbox

Remove or change: `src/app/(app)/inbox`, `components/fern/app/inbox.tsx`, the `inbox` view key and nav item (`shell.tsx`, `store.tsx`, `types.ts`, `proxy.ts` if it lists the route), the Today `inbox` widget and its sample data (`lib/fern/data.ts`), related CSS, the onboarding shell preview, and the Inbox lines in the landing hero mock and the About page (copy now says Pages). Also: the email-related store actions and types, the command palette entries, and Gmail in the brand list (`BRANDS` in `data.ts`). Tests that name `inbox` (`preferences`, `constraints`, `session`) are updated.

The saved Today layout is a `widgetOrder` string array. A migration rewrites existing rows (`inbox` becomes `pages`) and changes the column default. A single normalizer, used by the server read and the client store, drops unknown keys, removes duplicates and appends any missing widget, so an old or partly valid layout never breaks the page.

## Tests

- Server, with two-user negative tests for every function: another user's id is "not found" and changes nothing.
- Validation rejects: unknown block types, `javascript:` and `data:` links, oversized or too deep documents, duplicate block ids, table cell overflow.
- Move rules: cannot move under itself or a descendant, depth limit, positions stay unique under concurrent creates and moves. A trashed child never appears under a live parent. Restore re-checks depth and live count.
- A retried save with the same `saveId` after a committed save returns success; a different save against a moved revision returns a conflict.
- Revision conflict returns `conflict` and writes nothing. Trash hides the whole branch, restore falls back to the top level when the parent is gone, delete forever removes the branch.
- Plain text derivation (headings, lists, to-dos, tables, toggles, empty doc) and search.
- Migration: an existing `widgetOrder` containing `inbox` becomes `pages`.
- Browser check: create nested pages, type `/`, add a heading, a to-do and a table, reload and see it persist, edit in two tabs and see the conflict banner, pin to Today, trash and restore, two accounts stay separate, light and dark look right, phone width works.

## Build order inside the one PR

1. Schema, migration, validation, server functions and their tests.
2. Page tree, page view, editor, autosave, drafts and conflict handling.
3. Today widget, Inbox removal, landing and About copy, and the migration for saved layouts.

## Decisions made by me (the builder), please check

- Depth limit of 6 and 1,000 pages per account.
- Trash is manual: no automatic purge in v1.
- Search is a simple text match, not full-text ranking.
- No icons or covers in v1.
- The Today widget shows 5 pinned pages.
- "Keep mine" on a conflict creates a copy instead of a merge.

## Open risks

- Bundle size from BlockNote and Mantine. The editor code loads only on the page view.
- Mantine styles leaking into the rest of the app. They are scoped to the editor container and checked in both themes.
- The editor is a young dependency (0.x). It is pinned, and stored data is BlockNote's JSON, so a later upgrade would need a read of the changelog.
