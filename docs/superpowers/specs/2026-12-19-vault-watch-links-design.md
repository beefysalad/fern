# Vault watch links, Resume and IMDb paste: design

Date: 2026-12-19. Status: approved (reviewer PASS on revision 4).

## Intent

The Vault holds things to watch later. Today a movie or series found through TMDB can only open its TMDB page,
and a pasted link is the item itself. The owner watches on streaming sites whose episode URLs change every time.
They want to keep **the link they actually watch on** next to the title, open it in one click, and update it by hand
whenever it changes. They also want to paste an IMDb link and get a proper title.

Anyone using Fern gets this; the owner is the first user.

## Goals

1. Any Vault item can hold watch links. The first is the default and is what the card opens.
2. A series being watched has a **Resume** button that opens the default link and shows where they are (S2 · E4).
3. Updating the default link is fast and inline (no modal). After a successful "Next episode", Fern offers to paste the new link.
4. An item can hold up to 5 watch links with an optional label; the first is the default.
5. Pasting an `imdb.com/title/tt...` link in the add bar saves the matching TMDB title (poster, year, length).
6. Claude (MCP) can set a watch link and see it.
7. Undo after a delete brings the links back, atomically with the item.

## Non-goals and anti-goals

- No fetching of watch links on the server (no preview, no SSRF surface). A watch link is only stored and opened.
- No automatic tracking of what is playing on other sites, no browser extension, no bookmarklet (separate, later work).
- No where-to-watch provider data, no tags, no ratings, no per-episode link history.
- A watch link is never a duplicate key. `url`/`urlKey` keep their meaning ("the saved page itself").
- Anti-goal: a link feature that makes saving a title slower or adds a required field.

## Constraints

- Next.js app, Prisma on PostgreSQL, server actions, TanStack Query on the client (`useVault`).
- Existing limits: 500 items per account, URL up to 2000 characters, http(s) only, no credentials in URLs.
- Existing UI patterns: inline mini-forms on the card (see "Add length"), an edit sheet for the full form, a toast for Undo.
- Tests that touch the database run against the local `fern_test` database. Migrations are plain SQL files and run on deploy
  (`vercel-build` runs `prisma migrate deploy` in production). The owner will see the migration in the PR.
- Repo rule (CLAUDE.md): a visible change adds a changelog entry in `src/components/fern/landing/changelog.tsx`.

## Approaches considered

**A. One new JSON column `watchLinks` on `VaultItem` (chosen).** An array of up to 5 `{ label, url }`. The first is the default.
No extra table, the item stays one row, `toView`/undo/MCP stay simple, and 5 short links per item is tiny. Nothing searches by
watch link. Validation lives in one zod schema shared by server and client.

**B. A child table `VaultLink`.** Cleaner relationally, but every list, undo, restore and MCP path then needs joins or a second
fetch, and ordering needs a position column. Heavier than the problem; rejected.

**C. Reuse `url` for the single watch link.** Cheapest, but `url` is also the duplicate key and the link-preview source, and it cannot
hold several links. Rejected.

## Design

### Data and validation

`VaultItem.watchLinks Json @default("[]")` (SQL: `JSONB NOT NULL DEFAULT '[]'`).

```
type WatchLink = { label: string | null; url: string }
```

One shared schema in `src/lib/fern/vault.ts` (`watchLinksSchema`), used by the server, the actions, MCP and the client:

- At most 5 links (`VAULT_LIMITS.watchLinks = 5`). Order is meaningful: index 0 is the default.
- `url`: the raw string must start with `http://` or `https://` (case-insensitive) so a scheme-relative form like
  `https:example.com` is refused; it must parse with `new URL`, have no username or password, contain no control characters
  (U+0000 to U+001F, U+007F) and no whitespace. The **stored value is the parsed `href`** (normalized), and the 2000-character limit
  is enforced on that normalized value. The same stored value is what the page renders in the anchor.
- `label`: input may be missing, `null`, or a string. It is trimmed; empty or whitespace-only becomes `null`; at most 40 characters
  after trimming (`VAULT_LIMITS.watchLabel = 40`); no NUL, no other control characters, no lone surrogates (PostgreSQL JSONB
  refuses NUL and malformed Unicode). Output always has `label` present (string or `null`).
- Duplicate URLs inside one item are refused. "Duplicate" means the same normalized `href` (fragments and query are meaningful and kept;
  `urlKey` is deliberately not used because it drops fragments).
- Unknown properties on a link are refused.

Defensive read: `toView` parses the stored JSON with the same schema (lenient mode); a stored value that fails parsing yields `[]`
for that item and never throws (a corrupt row must not break the whole Vault list).

Pure helpers in the lib (shared by server and client, so optimistic updates match what the server will do):
- `defaultWatchUrl(item)`: `item.watchLinks[0]?.url ?? null`.
- `withDefaultLink(links, url | null)`: the result of "set or clear the default link". A non-null `url` is **validated and normalized
  first** (the same function the schema uses, so `https://EXAMPLE.com` and `https://example.com/` are the same link), and every
  comparison below uses the normalized value. An invalid url throws a `ZodError`.
  - `url === null`: remove index 0 (the next link, if any, becomes the default); empty list stays empty.
  - normalized `url` equals the current default: unchanged.
  - normalized `url` equals another link's URL: that link moves to index 0 with its own label, and the old default is dropped.
  - otherwise: index 0 gets the new url and keeps its label; with an empty list a new link with label `null` is added.
  - The result is validated by `watchLinksSchema`.

Views: `VaultItemView.watchLinks: WatchLink[]`.

### Server

Integration points that must all change (each has a test): `prisma/schema.prisma` + a hand-written migration, regenerate the client,
`itemSelect`, `ItemRow`/`toView`, `createSchema` (strict), `patchSchema` (strict), `CreateVaultInput`, `VaultPatch`, the Prisma
`Json` input typing (`watchLinks` is written as `Prisma.InputJsonValue`), existing `VaultItemView` fixtures in tests, the actions'
`patchInput`.

- `VaultPatch.watchLinks?: WatchLink[]` replaces the whole list (`[]` clears it). An omitted key leaves links untouched (tested).
  Used by the edit sheet, where the person edits the whole list on purpose.
- `CreateVaultInput.watchLinks?: WatchLink[]`, written in the same insert, so a created item has its links atomically.
- **New** `setDefaultWatchLink(userId, id, url | null): Promise<VaultItemView>` in `src/server/vault.ts`: one transaction that takes
  `lockUser`, loads the item with `ownedItem`, applies `withDefaultLink`, and writes it. Used by the card's inline editor
  (through a server action `setVaultWatchLink(id, url | null)`) and by the MCP tool, so quick edits cannot overwrite a concurrent change
  to another link. Unknown id: `VaultNotFoundError` (the action maps it to `missing`). Invalid URL: a `ZodError` (maps to `invalid`).
- No watch link is ever fetched by the server.

### Undo (restoring a deleted item)

- `undoPlan` carries `watchLinks` for all three plans. The three intake actions gain a trailing optional options argument, keeping
  today's parameters in place: `saveVaultTitle(input, opts?)`, `saveVaultLink(url, opts?)`, `saveVaultText(title, kind?, opts?)`, with
  `opts = { watchLinks?: WatchLink[]; restore?: boolean }`. The options are validated again with `watchLinksSchema` and passed through
  the intake functions into `createVaultItem` on every creating branch (including an IMDb match delegated to `intakeTitle`), so links
  are saved in the same insert as the item. Nothing is re-applied afterwards.
- A duplicate result (the item already exists, possibly restored from Finished) never overwrites the existing item's links.
- `restore: true` on `saveVaultLink` skips **only** IMDb enrichment (steps 2 to 5 below). Validation, the URL duplicate and capacity
  checks, the preview quota and the safe preview still run, so an item that was a plain saved link comes back as the same plain
  link and never turns into a TMDB title.
- `restorePatch` does not carry links (they travel with the create). Its existing behaviour for note, favorite and progress stays;
  that part's "a failed patch is ignored" behaviour is existing and not changed here.

### IMDb paste

- `imdbTitleId(url: URL): string | null` in `src/lib/fern/vault.ts`: hosts `imdb.com`, `www.imdb.com`, `m.imdb.com`, path
  `/title/tt` + 7 to 10 digits, optional trailing slash and anything after. Locale prefixes such as `/en/title/...` are not supported
  and fall through to the normal link save.
- `src/server/tmdb.ts` gains `findByImdbId(imdbId, deps?)`: `GET /find/{id}?external_source=imdb_id`, returns the first movie result,
  else the first TV result, as a `TitleHit`; `null` when TMDB has neither; `TmdbUnavailableError` on upstream failure.
- `intakeLink(userId, url, deps, opts?)` order (`restore` skips steps 2 to 5 only):
  1. Validate the URL string exactly as today (`invalid` before any outbound call).
  2. If it is an IMDb title URL: run `precheck` for the `urlKey` (an item saved earlier from this very link is returned as a duplicate;
     a full account returns `full`).
  3. `takeQuota(userId, "tmdb")`; exhausted returns `limited`.
  4. `findByImdbId`. No match, or TMDB unavailable: continue with the normal link flow below.
  5. A match goes to the existing `intakeTitle` (its own duplicate check, capacity check, quota and details call). Its `created` and
     `duplicate` results are returned as they are. `limited` is returned as `limited`. `unavailable` (details failed): continue with the
     normal link flow.
  6. Normal link flow: unchanged (`precheck`, preview quota, preview, create).
  An IMDb paste can therefore use two TMDB quota units. Dependencies (`find`, `details`, `preview`, `duplicate`) are injectable
  for tests, like the existing ones.

### UI

Card (`vault.tsx`):
- The footer action opens the default watch link when there is one, else `url`, else the TMDB page (today's behaviour).
  Label: a watching series with a watch link shows "Resume" and, when progress is set, "Resume · S2 E4"; any other item with a watch link
  shows "Watch"; otherwise "Open". The `aria-label` includes the title and the destination kind ("Resume Severance").
- All links are native anchors with `target="_blank"` and `rel="noopener noreferrer"`, using the stored normalized `href`. Labels render
  as plain React text.
- Watching series sort first in the open list for the "newest" and "oldest" sorts, not for "shortest".
- A link control under the progress and length row, same visual language as "Add length":
  - no links: "Add watch link" opens an inline field (paste, Enter saves, Escape cancels);
  - with links: "Change link" opens the same field prefilled with the default link; saving calls `setVaultWatchLink` (the label of the
    default link is kept). An empty value on a prefilled field clears the default link.
  - An invalid value keeps the field open with an inline message and does not call the server.
- "Next episode": the button is disabled while its save is pending. Only after the episode update succeeded, and only if the item has a
  default watch link, the inline field opens prefilled with that link, plus a "Skip" button. Skip (or Escape) changes nothing, so the
  existing link and label stay. If the episode save fails, the link field does not open.
- If an item has more than one link, a "N links" toggle expands the list (label or host, each an external link). The toggle is a
  `<button aria-expanded>`.
- Optimistic updates (`useVault`). All writes to one item (`editItem`, the new `setWatchLink(id, url | null)`, and `setDone`) go
  through one **serial queue per item id**, so the server sees them in the order the person made them. Each shows its optimistic change
  at once (`setWatchLink` uses `withDefaultLink`; `editItem` also maps `watchLinks`). Reconciliation rules:
  - A server response replaces the cached item only when no later write for that item is still queued, so an older response can never
    put old values back over a newer edit. The last response of a drained queue is authoritative because the writes were serialized.
  - A failed write restores only the fields it changed, and only if the cached value of each such field still equals what that write
    set (a newer edit to the same field wins). It shows the existing error toast.
  - **One shared pending group for the whole Vault query** (module level, so every consumer of `useVault` shares it; the
    `PendingGroup` / `invalidateWhenIdle` pattern in `src/components/optimistic.ts`). Every Vault write counts in it, whichever item it
    is for. Before an optimistic write the Vault query's in-flight fetches are cancelled (`cancelQueries`). A refetch of the Vault query
    (after a failure, or any invalidation we cause) runs only when the group is idle, so a refetch can never put old values over another
    item's pending write. A refetch already in flight is cancelled by the next write's `cancelQueries`.
  - The edit sheet no longer calls `editVaultItem` directly: it saves through a `useVault` method (`saveItem(id, patch)`) that returns
    the same result shape (`ok`, `rejected`) and takes part in the same queue, group and reconciliation rules.
  - The "no refetch over a pending write" rule also covers TanStack's automatic triggers (window focus, reconnect), not only explicit
    invalidations; the stale-fetch test exercises a focus-triggered refetch.
  - The existing `runOptimistic` ledger may be used instead of a hand-written queue if it meets the same tests below, but it does not
    serialize sends, so per-item send order must still be kept.

Edit sheet (`vault-edit.tsx`): a "Watch links" section: rows of label (optional) + URL, remove, "Make default" (moves to index 0), and
"Add another link" (up to 5). Validation messages inline. It is the existing sheet, not a new modal.
The sheet remembers the normalized link list it started from (a snapshot taken when it opens). Save sends `watchLinks` only when the
draft differs from that snapshot, so saving only a new title never touches links even if they changed elsewhere while the sheet was
open. When the person did change the list, the whole list is replaced (last writer wins; this is intentional and stated in the
PR notes).

Add bar: unchanged UI. An IMDb link just works through `saveVaultLink`.

CSS: new rules in `src/app/fern.css`, reusing existing tokens and the `vault-len-in` / `vault-start` look. Respect reduced motion.

### MCP

- `add_vault_item` accepts optional `watch_url`; it becomes the first watch link (validated by `watchLinksSchema`).
- New write tool `set_vault_watch_link { id, url | null }`, `destructive: true` (it can overwrite a link, like `set_vault_done`), calls
  `setDefaultWatchLink`, and returns `{ id, title, watchLinks }`.
- `list_vault` already returns the view, so `watchLinks` appears there.
- The exact tool-list assertion in the MCP tests is updated, and the new tool's annotations are tested.

### Changelog

One entry at the top of `LOG`, dated December 19, 2026, written for the person using Fern.

## Testing

- Lib (database-free): `watchLinksSchema` (limits, duplicates, bad schemes, `https:example.com`, credentials, control chars, NUL, labels:
  missing, whitespace, 41 chars, lone surrogate, unknown keys), `withDefaultLink` (every branch), `defaultWatchUrl`, `imdbTitleId`,
  sort order with watching first, `undoPlan` carries links.
- Server (test DB): create with links, patch omitted keeps links, patch `[]` clears, patch replaces, corrupt JSON reads as `[]`,
  ownership, `setDefaultWatchLink` (all branches, wrong user, concurrent calls do not lose a change), undo round trip (links restored
  in the create, duplicate does not overwrite).
- TMDB: `findByImdbId` with a fake `fetch` (movie, TV, none, upstream error).
- Intake: each step of the IMDb order (invalid, duplicate, full, limited, find none, find unavailable, details unavailable fallback,
  `restore: true` skips enrichment, created/duplicate from TMDB).
- Actions: new `patchInput` shape, `setVaultWatchLink` results (`ok`, `invalid`, `missing`).
- MCP: `add_vault_item` with `watch_url`, `set_vault_watch_link` set, clear, missing id, other user's id, annotations, tool-list assertion.
- Optimistic reconciliation (the pure parts are tested without React): an older successful response arriving after a newer edit does
  not overwrite it; an earlier failure with a later edit pending restores only its own fields; the cache agrees with the server after
  the queue drains; `setDone` shares the queue; a failed write for item A while a write for item B is pending does not refetch until
  B settles; a stale fetch resolving after a successful write does not overwrite it.
- Edit sheet: links changed externally while the sheet is open, then saving only the title, leaves the new links; an edited list is
  sent whole. Undo: a failed create followed by a retry still restores the links with the item.
- UI helpers that hold logic (button label choice, snapshot comparison) are pure functions with tests. Components are checked by
  running the app and exercising the flows.

## Left to the builder

- Exact class names and spacing in CSS; copy for validation messages (plain tone, as elsewhere in the Vault).

## Decisions I made without the owner (listed in the PR)

1. Up to 5 links, label max 40, the default is the first link.
2. Watching series sort first (newest/oldest sorts).
3. After a successful "Next episode" the link field opens automatically (with Skip), only when a link exists.
4. Button wording: Resume / Watch / Open.
5. An IMDb paste with no TMDB match, or an unavailable TMDB, falls back to the normal link save.
6. The migration is a hand-written SQL file, applied only to the local `fern_test` database; it reaches production on deploy.
7. Replacing the default link with a URL that is already another link promotes that link and drops the old default.
