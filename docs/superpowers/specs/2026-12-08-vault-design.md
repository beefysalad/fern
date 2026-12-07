# Vault: a save-for-later list for movies, series, videos and articles

Date: 2026-12-08. Status: draft for approval. Visual reference: the "Fern Vault: mockup" artifact (https://claude.ai/artifact/2L5rcpPgYng1PX3MG9LPHB), desktop and phone boards.

## Intent and why

The owner wants somewhere to park things to consume later: a movie they want to watch, an article to read, a YouTube video, with no time to do it now. Adding one must take seconds. Coming back later should answer "what can I fit in the time I have?" The owner asked for a UI that is clean, sleek, modern and fluid, and mobile friendly, mobile first.

The line between a Vault item and a task: a task is something to do by a time; a Vault item is something to enjoy whenever. Pages hold what you write; the Vault holds what you want to watch or read.

## Goals

- A **Vault** section in the sidebar (after Pages) with a quick-add bar at the top.
- Four kinds of item: Movie, Series, Video, Article.
- Adding by **title search** (movies and series, from TMDB, with poster, year and length) or by **pasting a link** (title and image read from the page). Anything else can be saved by typing a name with no poster.
- Browse by kind (All, Movies, Series, Videos, Articles) and by **time available** (Any, 20 min, 1 hour, 2 hours), with a line such as "5 of 8 fit in an hour".
- Mark an item Watched or Read (it moves to a Finished list) and undo that. Delete an item.
- Mobile first: compact rows on a phone, a card grid from 640px, the sidebar from 860px, tap targets at least 44px, light and dark themes, reduced motion respected.

## Non-goals (v1)

Podcasts, games and books. Ratings, notes, tags, custom lists. Sharing or collaboration. Streaming-service availability. Reminders or scheduling ("watch Friday"). Fetching YouTube video length (needs the YouTube Data API). Saving from the phone's share sheet. A Today tile. Importing from other apps. Recommendations.

## Anti-goals

- Pasting a link must never let a user make the server fetch internal addresses (see Link preview).
- No third-party key may reach the browser.
- Vault must not stop working when TMDB is down or unconfigured: saving by typing or by link still works.
- Nothing in one account may be readable or writable from another.

## Constraints

- Next.js 16 with `cacheComponents`, React 19.3, Prisma 7, Neon. Every data function takes the user id first and scopes by it, as in `src/server/pages.ts`. Read `node_modules/next/dist/docs/` before writing routes.
- Authenticated routes read the session behind a Suspense boundary, like the other `(app)` routes.
- TMDB is free for non-commercial use with a visible credit ("Movie and series data from TMDB"). Commercial use needs a license from TMDB. The owner should re-check the terms before Fern goes public or paid.
- A migration is needed. Production applies it on the next production deploy via `vercel-build`. CHECK constraints go in the migration SQL and are mirrored in `prisma/checks.sql`, as for Pages.
- Vercel preview deploys do not run `prisma migrate deploy` (only production does, per `vercel-build`), so a preview of this branch needs a branch database or a manual migration, or the Vault page will fail on a missing table.
- New env var `TMDB_API_KEY` (a v4 read access token), server only.

## Approaches considered

- **Where the data comes from.** A: manual entry only (title and kind): cheap, but no posters and no lengths, so the time filter is empty. **B: TMDB for movies and series, link reading for videos and articles (chosen):** posters and runtimes for the content people search by name, and links for the rest. C: add the YouTube Data API now for video length: gives the time filter full coverage but needs a second key and quota handling, so it is left for later.
- **Where it lives.** A: a special kind of Page. B: a Vault table of its own (chosen). Pages are free-form documents with a revision and conflict model; Vault items are small structured rows with a done state, so sharing a table would mean fighting both.
- **Filtering.** A: server-side queries per filter. **B: load the account's items (capped at 500) and filter on the client (chosen):** instant, fluid tab and chip switching, and no round trip per tap.

## Design

### Data

New enum `VaultKind { MOVIE SERIES VIDEO ARTICLE }` and model `VaultItem`:

| Field | Notes |
|---|---|
| `id` | uuid |
| `userId` | owner, cascade delete |
| `kind` | `VaultKind` |
| `title` | 1 to 200 characters |
| `url` | nullable, the link as saved (http or https), at most 2,000 characters |
| `urlKey` | nullable, the normalized form used for duplicate detection (see Duplicates), at most 2,000 characters |
| `sourceHost` | nullable, such as `youtube.com`, shown as the source line |
| `tmdbId` | nullable int, set for items chosen from search |
| `year` | nullable int |
| `lengthMins` | nullable int, 1 to 1,440 (CHECK in the migration). Movie: runtime. Series: typical episode length. Article: estimated read time. Video: null in v1 |
| `posterPath` | nullable. TMDB poster path (not a full URL) for movies and series |
| `imageUrl` | nullable. Image found on a linked page or video thumbnail |
| `doneAt` | nullable, set when marked Watched or Read |
| `createdAt`, `updatedAt` | as elsewhere |

Indexes: `(userId, doneAt, createdAt)`. Uniqueness: `(userId, kind, tmdbId)` and `(userId, urlKey)`. Rows with a null `tmdbId` or `urlKey` (manual saves) never conflict, which is intended. Keep the same conventions as `Page`: `@default(uuid())`, a `User` back relation, cascade delete, `@db.Timestamptz(3)`.

**Duplicates.** `urlKey` is built by lowercasing the host, dropping the fragment, default ports and tracking parameters (`utm_*`, `fbclid`, `gclid`), sorting the remaining query parameters and trimming a trailing slash. Other query parameters are kept, since they can identify different pages. YouTube links (`youtube.com/watch`, `youtu.be`, `m.youtube.com`) reduce to `youtube.com/watch?v=ID`. Saving something already present returns the existing item with "Already in your Vault"; if that item is in Finished, it is moved back to the list ("Back in your Vault"). A unique violation from two simultaneous saves maps to the same result.

**Cap.** At most 500 items per account, finished ones included, which is what makes client-side filtering safe. The count and the insert happen in one transaction that takes the same `SELECT ... FOR UPDATE` lock on the user row as `src/server/pages.ts`, so two simultaneous saves at 499 cannot both succeed. Link and TMDB fetches happen before the lock, never inside it. At the cap, saving shows "Your Vault is full. Delete or finish some items to add more." 

### TMDB (`src/server/tmdb.ts`)

- `searchTitles(query)`: calls TMDB's multi search, keeps only movie and tv results, returns at most 6 with id, kind, title, year and poster path. Queries under 2 characters are not sent. The client debounces about 300 ms and ignores out-of-date responses.
- `getTitleDetails(kind, id)`: called when a result is chosen, to get runtime (movie) or typical episode length (series). TMDB's search results do not include runtime, so the dropdown shows kind and year only; the mockup shows lengths in the dropdown for illustration.
- Posters are shown from `https://image.tmdb.org/t/p/w185` in the dropdown and `w342` on cards. The host is added to the Next.js image configuration.
- Poster URLs are only ever built from a stored `posterPath` that matches `^/[A-Za-z0-9._-]+$`.
- If `TMDB_API_KEY` is missing or TMDB errors, the dropdown shows "Search is unavailable right now" and the save-by-typing row still works.
- Search and link preview share a per-user request limit and a limit on simultaneous previews (numbers are the builder's call). The counter lives in the database, not in memory, because serverless instances do not share memory.

### Link preview (`src/server/link-preview.ts`)

Given a pasted URL: YouTube links (the parsed hostname must exactly equal `youtube.com`, `www.youtube.com`, `m.youtube.com` or `youtu.be`; no substring or suffix matching) use YouTube's public oEmbed endpoint, a fixed address that returns JSON. That is a separate code path from the HTML fetch, with its own response schema, timeout and size cap; the thumbnail must be an `https` URL on `i.ytimg.com`. Other links are fetched server side and only the title, site name and `og:image` are kept; read time is estimated from the visible word count at about 230 words a minute. The fetched page is never stored or rendered.

Because the server fetches a user-supplied address, all of these are required:

- Only `http` and `https`, no credentials in the URL, standard ports only.
- Pinning the checked address needs a mechanism, because plain `fetch` resolves the name again. Use an `undici` agent (or `http.request`) with a custom `lookup` that returns only the validated address, keeping the original hostname for the Host header and TLS.
- Resolve the hostname and reject loopback, private, link-local (including `169.254.169.254`), unique-local and other reserved ranges, for IPv4 and IPv6. Connect to the resolved address that was checked, so a second DNS answer cannot swap it.
- Follow at most 3 redirects, re-checking every hop the same way.
- One 5 second deadline covering DNS, redirects and reading the body, a 1 MB cap on the body, `text/html` only (YouTube's JSON path accepts `application/json`).
- If anything fails, the item is still saved with the URL's host as the title and no image. A failure never blocks saving.

Images from linked pages are separate untrusted URLs. A stored `imageUrl` must be absolute `https`, with no credentials and at most 2,000 characters (relative `og:image` values are resolved against the page URL first). They render with a plain `<img>` using `referrerpolicy="no-referrer"` and `loading="lazy"`, and fall back to the tinted cover on error. They must not go through `next/image`: that would need a wildcard `remotePatterns` and turn the optimizer into an open proxy. Known trade-off: the reader's browser contacts the image host directly. If that is not acceptable, the alternative is to drop linked-page images and show the tinted cover only; any server-side image proxy would need the same address pinning and redirect checks as the page fetch. The project has no Content-Security-Policy today; if one is added, `img-src` must allow this.

### Server actions (`src/app/actions/vault.ts` over `src/server/vault.ts`)

The server functions in `src/server/vault.ts` take the user id first. The server actions are thin wrappers that get the user from `requireUser()` and never accept a user id from the client, as `src/app/actions/pages.ts` does. Functions: `listVault`, `searchTitles`, `createVaultItem(userId, input)` (from a search result, a link, or typed text; detects kind from the input as in the mockup: YouTube link is Video, any other link is Article, typed text is Movie unless chosen from a Series result), `setVaultDone(userId, id, done)`, `updateVaultItem(userId, id, { title?, lengthMins?, kind? })` so a missing length can be filled in by hand (`lengthMins` must be a whole number from 1 to 1,440 or null; `kind` cannot be changed on an item that has a `tmdbId`, since movie and series ids are separate namespaces), and `deleteVaultItem(userId, id)`. Every function scopes by user; another user's id is "not found".

### UI

Follows the mockup. Fern's tokens (accent, soft surfaces, 16px card radius, Geist) and both themes.

- **Sidebar:** Vault item after Pages, with a bookmark icon. A command palette entry "Open Vault". On phones, use whatever the app's existing mobile navigation does; the mockup's scrolling pill nav is a stand-in.
- **Add bar:** a text field with a Save button. Typing a title opens a results dropdown (poster, title, kind and year, Save), ending with "Save "x" without a poster". Pasting a link shows a "Link from host" row. Enter saves the first sensible choice. The credit line appears under TMDB results.
- **Filters:** a type control (All, Movies, Series, Videos, Articles, with counts) and time chips. On a phone both scroll sideways instead of wrapping. An item with no known length is hidden by a time filter, and when one is active an "Include unknown length (N)" toggle appears beside the chips so videos saved in v1 can still be found.
- **List:** one column of compact rows on a phone (96px cover), a card grid from 640px (cover, kind label, length badge, title clamped to two lines, source and age, Open and Watched or Read buttons). Open goes to the link, or for TMDB items to the title's TMDB page.
- **Edit:** tapping a card's title (or a menu on the row) opens a small sheet to change the title, length (empty allowed) and, for items without a poster match, the kind. This is the only way to give a saved video a length in v1.
- **Delete:** removes the item at once with an "Undo" toast. Undo re-creates it through `createVaultItem` from a copy held in the browser, and says "Already in your Vault" if the same item was added again in the meantime.
- **Finished:** a list under the cards with Undo.
- **States:** a first-time empty Vault explaining how to add something; "Nothing fits that window"; a skeleton while loading; saving is optimistic with a quiet error toast and rollback on failure.
- **Motion:** card lift on hover, press scale on buttons, soft focus ring on the add bar; none of it under `prefers-reduced-motion`.
- **Credit:** "Movie and series data from TMDB" in the dropdown and on the About page.

## Tests

- Server, two-user negative tests for every function.
- Duplicate protection by TMDB id and by normalized URL (`youtu.be` against `youtube.com/watch`, trailing slash, `utm_*`, host case, a different `?v=` stays distinct); a duplicate of a Finished item moves it back. Two simultaneous saves of the same item. The 500 item cap, including two simultaneous saves at 499.
- Editing: kind change refused when `tmdbId` is set; `lengthMins` of 0, negative and over 1,440 refused.
- Link preview safety: `localhost`, `127.0.0.1`, `169.254.169.254`, `10.x`, an IPv6 loopback, a hostname that resolves to a private address, a redirect to a private address, a non-HTML response, an oversized body, a slow response, a hostname that returns a public address first and a private one second (rebinding), `evilyoutube.com` and `youtube.com.attacker.test`, an `og:image` that is `http`, `data:`, `javascript:` or an internal address. Each is refused without leaking why, and the item still saves with a fallback title.
- TMDB client with mocked responses: movie and tv kept, people dropped, missing key, upstream error, short query not sent.
- Kind detection from input. Read-time estimate. The pure filter function (kind, time window, unknown lengths, counts, summary line).
- Browser check: add by search, by YouTube link, by article link, by typed text; filter by kind and time; mark done and undo; delete; phone width, desktop width, light and dark; TMDB key removed (typed and link saving still work).

## Build order

1. Schema, migration, checks, server functions and tests (TMDB client and link preview first, since they carry the risk).
2. Vault page: add bar and dropdown, filters, cards and rows, Finished list.
3. Sidebar and command palette entry, credit on About, empty and error states, browser check at phone and desktop widths.

## Decisions made by me, please check

- Series are their own kind and tab (the mockup shows it), not a flavour of Movie.
- Video length is blank in v1; it can be typed in by hand. YouTube Data API is a later add.
- Client-side filtering with a 500 item cap.
- Deleting is permanent, with an undo toast that re-creates the item from a browser-held copy; the 500 item cap counts finished items too.
- Typed text with no poster defaults to Movie; the kind can be changed afterwards (not for TMDB items).
- Linked-page images load straight from their host in the reader's browser, with no proxy. This is the simplest safe option, but it is a privacy trade-off you may want to veto.
- Saving something that is already in Finished moves it back to the list instead of refusing.
- No Today tile and no share-sheet capture in v1. A Today tile ("something to watch tonight") is a small follow-up. Phone share-sheet capture only works through the Web Share Target, which needs Fern installed as a PWA and is not supported on iOS Safari.
- The branch and PR are to be agreed when the plan is written; no PR is opened unless asked.
