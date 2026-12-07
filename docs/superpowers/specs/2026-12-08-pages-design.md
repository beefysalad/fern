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
| `parentId` | nullable self reference, `onDelete: Restrict` (pages are soft deleted, see below) |
| `title` | 0 to 200 characters, shown as "Untitled" when empty |
| `doc` | JSONB, the block array, default `[]` |
| `plainText` | derived on the server from `doc`, at most 20,000 characters, used for search and the Today preview |
| `position` | integer order among siblings |
| `pinnedToday` | boolean |
| `revision` | integer, starts at 1, increments on every content save (conflict check) |
| `deletedAt` | nullable, set on the root of a trashed branch only |
| `createdAt`, `updatedAt` | as elsewhere |

Indexes: `(userId, parentId, position)`, `(userId, deletedAt)`, `(userId, pinnedToday)`. `prisma/checks.sql` gains constraints for title length and non-negative `position`.

Limits (the builder may adjust within reason): depth at most 6 levels, at most 1,000 live pages per account.

### Server (`src/server/pages.ts`, called from server actions)

- `listPageTree(userId)`: lightweight rows only (id, parentId, title, position, pinnedToday, updatedAt), no document bodies. Trashed branches are excluded and listed by `listTrash(userId)`.
- `getPage(userId, id)`: one page with its `doc` and `revision`, ownership-scoped. Not found for other users' ids.
- `createPage(userId, { parentId?, title? })`: appended last among siblings. Locks the user row so two simultaneous creates keep positions unique, like habits do today.
- `savePage(userId, id, { title?, doc?, baseRevision })`: validates, then writes with a conditional update on `revision = baseRevision`. If the revision moved, nothing is written and the result is `{ conflict: true, latest }`. On success returns the new revision.
- `movePage(userId, id, { parentId, position })`: rejects a move under itself or one of its descendants (walks ancestors inside the locked transaction) and anything that breaks the depth limit.
- `reorderPages`, `pinPage(userId, id, pinned)`.
- `trashPage(userId, id)`: sets `deletedAt` on the branch root. Descendants are hidden through it, not individually marked. `restorePage` clears it, returning the page to its old parent if that parent is still live, otherwise to the top level. `deletePageForever(userId, id)` removes the branch for good and needs an explicit confirmation in the UI. There is no automatic purge in v1.
- `searchPages(userId, query)`: case-insensitive match on title and `plainText`, at most 20 results.

**Validation of `doc`** (recursive, on every save): allowed block types only; allowed props and inline styles only; inline content limited to text and links; link URLs must be http, https or mailto; block ids unique; nesting depth at most 8; at most 3,000 blocks and 2,000 table cells; at most 300 KB serialized. The server never renders `doc` to HTML; BlockNote on the client does.

### UI

- Routes `/pages` (empty state and recent pages) and `/pages/[id]`. The sidebar item replaces Inbox. The tree is expandable, collapse state is kept per device, and the open page is highlighted. Rows have a `+` to add a child and a menu for rename, move, pin and delete.
- Page view: breadcrumb, save status, "Pin to Today", a large title, then the editor. The editor loads through a client-only dynamic import with a skeleton.
- Phones: the tree opens as a sheet, and the page takes the full width.
- Theme: BlockNote's Mantine UI is themed through Fern's CSS variables and follows `data-theme` in both light and dark, the same way the Turnstile widget does.
- Today: the `inbox` widget is replaced by a `pages` widget listing up to 5 pinned pages (title and last edited). Empty state explains how to pin.

### Autosave and safety

- Changes save about 800 ms after the last keystroke, and immediately when the page loses focus, is closed, or the tab is hidden. Saves for one page are serialized so a slow save cannot overwrite a newer one.
- Because browsers can cancel pending server actions on navigation, each unsaved edit is also kept as a draft in `localStorage` (keyed by user and page) until the save is confirmed. On the next open, a newer draft offers "Restore unsaved changes". Leaving or signing out with unsaved changes shows a warning.
- Status shows "Saving…", "Saved", or "Not saved, retrying" with the text kept in memory.
- Conflict (the revision moved, for example from a second tab): editing stops, a banner explains, and the person chooses "Reload their version" or "Keep mine as a copy", which saves their text as a new page next to the original titled "(copy)". Nothing is overwritten silently.

### Removing Inbox

Remove or change: `src/app/(app)/inbox`, `components/fern/app/inbox.tsx`, the `inbox` view key and nav item (`shell.tsx`, `store.tsx`, `types.ts`, `proxy.ts` if it lists the route), the Today `inbox` widget and its sample data (`lib/fern/data.ts`), related CSS, the onboarding shell preview, and the Inbox lines in the landing hero mock and the About page (copy now says Pages). Tests that name `inbox` (`preferences`, `constraints`, `session`) are updated.

The saved Today layout is a `widgetOrder` string array. A migration rewrites existing rows (`inbox` becomes `pages`) and changes the column default. The client also drops unknown widget keys when reading, so an old cached layout never breaks the page.

## Tests

- Server, with two-user negative tests for every function: another user's id is "not found" and changes nothing.
- Validation rejects: unknown block types, `javascript:` and `data:` links, oversized or too deep documents, duplicate block ids, table cell overflow.
- Move rules: cannot move under itself or a descendant, depth limit, positions stay unique under concurrent creates.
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
