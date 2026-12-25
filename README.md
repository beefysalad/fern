<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/fern-logo-dark.svg">
    <img src="public/brand/fern-logo-light.svg" alt="Fern" height="56">
  </picture>
</p>

<p align="center"><b>Your whole life, on one calm page.</b></p>

<p align="center">
  Tasks, calendar, habits, money, notes and a watch-later Vault, gathered into a single Today view.<br>
  Built by one person, free to use, with no ads and no tracking.
</p>

<p align="center">
  <a href="https://fernlife.site">fernlife.site</a> ·
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#running-it-locally">Run it locally</a> ·
  <a href="LICENSE">MIT License</a>
</p>

<p align="center">
  <img src="public/video/fern-tour-poster.jpg" alt="Fern's Today page: a timeline of the day with meetings, tasks and habits, and cards for focus tasks, habits and bills due soon" width="880">
</p>

## Why Fern

A to-do app, a calendar, a notes file, a banking app and a pile of unread tabs each work fine on
their own. Together they make you the one holding everything in your head. Fern puts the day on one
page and keeps it quiet. There's no streak guilt, no notification storms, and no dashboards that need
their own dashboard.

It's built for one person's life, not a team. There are no shared boards, assignees or workspaces.

## Features

| | |
| --- | --- |
| **Today** | One timeline of the day's events, timed tasks and habits, with a red "now" line. Cards for focus tasks, habits, bills due soon and pinned pages. Reorder the cards in Settings; empty cards shrink to small tiles. |
| **Tasks** | Lists (Work, Personal, Health, Home), due dates and times, and statuses. Switch between a list grouped by when things are due and a board by status. |
| **Calendar** | A week view with two-way Google Calendar sync. Events made in Fern show up in Google, and Google's show up in Fern. Meeting links get a Join button. |
| **Reminders** | Set when you want a nudge (on the day, a day before, a week before). A bell in the top bar collects what's due, and you can snooze from it. |
| **Habits** | Daily, weekday or weekly habits, plus amount goals like "2.5 L of water". Streaks, a week strip and an eight-week history. Skip a day without breaking anything. |
| **Money** | Bills and subscriptions in the order they hit, with overdue, this week and next 30 days at a glance. Brand logos, a four-week outlook and a yearly subscription review. |
| **Pages** | Nested notes with headings, to-dos and tables, a page tree with icons, breadcrumbs, search, pinning to Today, and a trash you can restore from. |
| **Vault** | Save movies, series, videos and articles by searching a title (via TMDB) or pasting a link. Tell it how much time you have and it shows only what fits. |
| **Everywhere** | A command palette (`Ctrl K`), light and dark themes with an accent colour, your own time zone for what "today" means, a phone layout, and installing as an app (PWA). |

What's shipped and what's being considered is on the public [changelog](https://fernlife.site/changelog).

## The logo

<img src="public/brand/fern-mark.svg" alt="" width="48" align="left">

The mark is a single fern frond on a rounded violet square. A fern unfurls one leaflet at a time and
each frond is made of smaller copies of itself, which is how a good day goes too. Ferns also grow
happily in the shade and have been around for hundreds of millions of years. That quiet, steady
character is what Fern is meant to feel like.

<br clear="left">

| File | Use |
| --- | --- |
| `public/brand/fern-mark.svg`, `fern-mark-dark.svg` | The mark on its own (light and dark surfaces) |
| `public/brand/fern-logo-light.svg`, `fern-logo-dark.svg` | Mark and wordmark together |
| `src/app/icon.svg`, `favicon.ico`, `apple-icon.png` | Browser and iOS icons |
| `public/icons/*` | Install icons for the web app manifest, including a maskable icon |

The PNGs are generated from the SVG masters by `scripts/generate-brand-icons.mjs` and
`scripts/generate-pwa-icons.mjs`. Edit the SVGs, never the PNGs.

## Architecture

Fern is a single Next.js app. The browser never talks to the database directly: every read and
write goes through a server action that checks the session first.

```mermaid
flowchart LR
  subgraph Browser
    UI["React UI<br/>(components/fern)"] --> RQ["TanStack Query hooks<br/>(components/fern/hooks)"]
  end
  RQ -- "server actions" --> A["app/actions/*<br/>requireUser() + Zod"]
  A --> S["server/*<br/>data access, scoped by user id"]
  S --> P[("PostgreSQL<br/>via Prisma 7")]
  S --> G["Google Calendar API"]
  S --> T["TMDB"]
  S --> R["Resend (email)"]
  Auth["Better Auth<br/>/api/auth"] --> P
  Proxy["proxy.ts<br/>optimistic redirects"] -.-> UI
```

**Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query,
Prisma 7 on PostgreSQL (`@prisma/adapter-pg`), Better Auth (email and password, plus Google),
BlockNote for the page editor, Framer Motion, and Vitest.

### How a request flows

1. **`src/proxy.ts`** does cheap, optimistic redirects: no session cookie means `/auth`, and a
   signed-in visitor on the landing page goes to `/today`. It only checks that a cookie exists.
2. **`src/app/(app)/layout.tsx`** loads the first paint on the server (tasks, events, preferences),
   so the app shell renders with real data before any client fetch.
3. **Client hooks** in `src/components/fern/hooks` wrap server actions in TanStack Query. Mutations
   invalidate the matching query keys (`src/components/query-keys.ts`).
4. **Server actions** in `src/app/actions` call `requireUser()` and validate every input with Zod.
   This is where real authorization happens.
5. **Data access** in `src/server` takes the user id as its first argument and scopes every query by
   it, so one user can never read another's rows.

### Design rules the code follows

- **Dates are calendar days in the user's time zone.** "Today" always comes from the zone saved in
  preferences (`src/lib/fern/dates.ts`). In code, dates are `YYYY-MM-DD` strings, never `Date`
  objects that drift across zones.
- **Money is integer cents.** There's no floating point anywhere near a currency amount.
- **Rules live in pure modules.** Recurrence, habit streaks, reminder timing, page trees and the
  Vault's time filter are plain functions in `src/lib/fern`, tested without a database.
- **The database guards itself too.** Beyond Prisma's schema, raw `CHECK` constraints in
  `prisma/checks.sql` reject impossible rows.
- **Outbound fetches are fenced.** Link previews for the Vault go through `src/server/safe-fetch.ts`,
  which blocks private addresses and caps size and time.

### Google Calendar sync

The sync engine (`src/server/calendar-sync.ts`) is provider-agnostic. It pulls changes with
incremental sync tokens and pushes events saved or deleted in Fern. A Google adapter
(`src/server/google-calendar.ts`) does the API calls, and a fake adapter backs the tests. The open app
syncs every five minutes while the tab is visible. Tokens and sync positions never leave the server;
the browser only sees a connection status.

### Where things live

| Path | What's there |
| --- | --- |
| `src/app` | Routes. `(app)` is the signed-in app; the rest are the landing, about, changelog, review, legal and auth pages. |
| `src/app/actions` | Server actions, one file per area. |
| `src/server` | Data access, Google Calendar, TMDB, email, link previews, Vault quotas, seeding. |
| `src/lib/fern` | Pure domain logic and input schemas (dates, recurrence, habits, money, reminders, pages, Vault). |
| `src/lib/auth.ts`, `auth-client.ts`, `src/server/session.ts` | Authentication. |
| `src/components/fern` | The UI: `app/` for the signed-in screens, `landing/` for the marketing site, `onboarding/` for first run. |
| `src/app/fern.css` | The design system: tokens for light and dark, and every component style. |
| `prisma/schema.prisma`, `prisma/migrations` | The database schema and its history. |

## Running it locally

```sh
npm install
cp .env.example .env     # then fill it in, see "Environment variables"
npx prisma migrate dev   # creates the tables in your local database
npm run dev              # http://localhost:3000
```

Prisma 7 reads the database URL for migrations from `prisma.config.ts`, and the app connects through
the `@prisma/adapter-pg` driver adapter. `npm run build` fails on purpose when `BETTER_AUTH_SECRET`
or `BETTER_AUTH_URL` is missing.

### Commands

- `npm run dev`: start development.
- `npm run build`: generate Prisma Client and build for production.
- `npm start`: serve the production build.
- `npm run lint`: run ESLint.
- `npm test`: run the tests against a **separate test database**. Create `.env.test` with a
  `DATABASE_URL` whose database name ends in `_test` (for example `fern_test`) and run the migrations
  there first (`npx prisma migrate deploy` with that URL). The tests refuse any other name.
- `npm run db:generate`, `db:validate`, `db:migrate`, `db:studio`: Prisma helpers.
- `npm run db:seed -- --user <user id> --yes-seed-dev`: fill one existing account with sample content.
  Refuses without both flags, never picks a user itself, and refuses unless the database is named
  `fern` or ends in `_dev` or `_test`.

### Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime connection. On Vercel/Neon use the **pooled** string. |
| `DIRECT_URL` | Direct (non-pooled) connection for migrations. Optional on Vercel: the Neon integration's `DATABASE_URL_UNPOOLED` is used if this is not set. |
| `BETTER_AUTH_SECRET` | Random secret, `openssl rand -base64 32`. Required. |
| `BETTER_AUTH_URL` | The app's public origin, for example `http://localhost:3000`. Required. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in and Calendar sync. Set both or neither. |
| `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_SLUG` | Importing GitHub issues into Projects. Set all three or none. |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_ALLOWED_EMAILS` | Showing what you are listening to in Virtual Home. The last one lists who may connect Spotify. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Optional. A private Cloudflare R2 bucket for project logos. Set all four or none; without them projects show their first letter. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Optional Cloudflare Turnstile on email sign-in. Set both or neither. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional. Sends confirmation and password reset emails through Resend. Without them (local development), emails aren't sent. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Optional. The contact address shown on the Privacy and Terms pages. |
| `TMDB_API_KEY` | Optional. A TMDB **v4 read access token** (not the v3 API key), server only, free for personal use: create it at themoviedb.org under Settings > API. Powers movie and series search in the Vault. Without it, typing a title shows "Search is unavailable right now"; saving links and typed text keeps working. |

### Deploying to Vercel

- Set the variables above for Production. Use the pooled string for `DATABASE_URL`.
- `vercel-build` runs `prisma migrate deploy` on **production** deployments only, before `next build`.
  A failed migration fails the build. Preview deployments never migrate, so a preview of a branch
  with a new migration needs its own branch database or a manual `prisma migrate deploy` against its
  database.
- Project logos need two private Cloudflare R2 buckets, one for production and one for everything else, each with its own
  key: see [`docs/better-auth-setup.md`](docs/better-auth-setup.md). To check a bucket, run
  `npx tsx --conditions=react-server scripts/storage.ts check`.
- Deleting an account by hand: delete its files first. With the production `R2_` settings, run
  `npx tsx --conditions=react-server scripts/storage.ts delete-account <user id>` to see how many there are, and again with
  `--yes` to delete them. Then delete the user from the database.
- Google redirect URI to register: `https://<your-domain>/api/auth/callback/google`.
- The steps that still need a human (Google console, Turnstile, hosted database) are in
  [`docs/better-auth-setup.md`](docs/better-auth-setup.md).

## Desktop app

An optional Mac and Windows app for people who would rather not keep Fern in a browser tab. It is a thin
Tauri 2 shell around the hosted site, so it is always up to date and has no offline mode. Downloads are on
`/download` (GitHub Releases, `desktop-vX.Y.Z` tags). The builds are not signed with a paid certificate, so
the download page explains the first-launch prompts. Mac needs macOS 14 or later.

- Code is in `src-tauri/`. The web side lives under `src/app/desktop`, `src/app/download` and
  `src/lib/fern/desktop*.ts`. The design is in `docs/superpowers/specs/2026-12-19-desktop-app-design.md`.
- Google sign-in and Calendar connect happen in the user's browser, then hand back through the `fern://`
  link with a single-use code (`/api/auth/desktop/exchange`). The remote site gets no Tauri IPC.
- Run it against a local server with `npm run dev` in one terminal and `npm run desktop:dev` in another
  (Rust required; the debug app talks to `http://localhost:3000`). Build a bundle with `npm run desktop:build`.
- Releases: push a `desktop-vX.Y.Z` tag whose version matches `src-tauri/tauri.conf.json`;
  `.github/workflows/desktop-release.yml` builds both platforms and publishes the release.
- Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml`.

## Credits

Movie and series data and posters come from [TMDB](https://www.themoviedb.org). Fern uses the TMDB
API but isn't endorsed or certified by TMDB.

## License

[MIT](LICENSE) © 2026 Patrick
