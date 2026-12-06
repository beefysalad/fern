# Fern: data model and auth design

Status: revision 2, for owner approval (incorporates Codex's review). Date: 2026-12-07.

## Intent

Fern is a "life OS" web app: one Today page that brings together tasks, calendar, habits, money and (later) email. A clickable prototype exists as an artifact and is being ported into this Next.js app. This design covers the database model and sign-in so the ported UI can run on real data.

Real users today: the owner and one friend. Anyone can sign up (no allowlist), but nobody is expected to find the app by accident, so abuse handling is out of scope. Keeping the two people's data apart is still required.

## Goals

- Real persistence for tasks, lists, events, habits, money and preferences, in the local Postgres `fern` database now and a hosted Postgres on Vercel later.
- Sign in with Google, or with email and password.
- Every person only ever sees and changes their own data.
- A schema the prototype's UI can read without contortions (streaks, the 12-week habit grid, month spend by category, "due today").
- A seed script that loads the prototype's sample data for a chosen user, for development.

## Non-goals (decided)

- Teams, orgs, sharing between users, plans or billing. Each Fern is fully separate.
- Invite-only or allowlisted sign-up; rate limiting and abuse handling.
- Push notifications and reminders. A task keeps `dueDate` and optional `dueTime`; a reminder table comes later (ntfy; on Vercel the scheduler would be an external pinger calling a cron endpoint).
- Gmail and Calendar sync, and therefore `Email` and `ActionItem` tables. The Inbox page reads a static sample-data module until then.
- Recurring tasks, events, bills or subscriptions; tags; income tracking; multi-currency.
- Composite same-owner foreign keys (considered, see Data access rule).
- An email provider, email verification and the public "forgot password" flow.

## Anti-goals (a failure even if it works)

- Any query or write that touches another user's rows, including by linking to another user's list, task, habit or bill.
- Cached data (server or browser) that shows one user's data to another.
- Money stored as floating point.
- Auth enforced only by the proxy redirect, with no real session check where data is read.
- Paying the same bill twice.

## Constraints

- Next.js 16 App Router, TypeScript, Prisma 7 with the `@prisma/adapter-pg` driver adapter, Postgres. The repo's `AGENTS.md` says this Next.js has breaking changes: read the relevant guide in `node_modules/next/dist/docs/` before writing code.
- Prisma and its client and adapter stay pinned to a compatible 7.x release (Codex reported the newest npm release is a Prisma 8 release candidate that the current Better Auth adapter does not support; the builder verifies). Same Prisma 7 layout as rallyhub: `prisma.config.ts`, no URL in `schema.prisma`.
- Deployed on Vercel (serverless).
- Auth library: Better Auth. Auth table shapes come from Better Auth's generator, not hand-written.

## Approaches considered

Model scope:
- A. Everything now, including `Email` and `ActionItem`: inbox on real tables from day one, but two tables sit empty and their shape is a guess before real Gmail data exists.
- B. Lean now, email later (chosen by the owner). The email tables are added in the Gmail-sync migration.

Sign-in:
- Google only: simplest, and gives Gmail permissions in the same step later.
- Google plus email and password (chosen by the owner): a fallback for anyone without a Google account, at the cost of more code and the account-linking and reset caveats below.

Auth library alternatives (Auth.js, Clerk, Supabase Auth) were set aside: Better Auth keeps users in Fern's own Postgres, costs nothing, and the owner already knows it.

Same-owner enforcement: composite foreign keys (`[id, userId]` on parents) would make the database itself refuse cross-user links, but they complicate the schema and `SetNull` behavior considerably. For two users the owner-scoped code path plus two-user tests is the chosen approach; revisit if Fern ever opens up.

## Design

### Authentication (Better Auth)

- Packages: `better-auth` and `@better-auth/prisma-adapter` at compatible pinned versions (check rallyhub's `package.json` and current docs).
- `src/lib/auth.ts`: `betterAuth` with `prismaAdapter(db, { provider: "postgresql" })` (add `transaction: true` if auth writes need it), `emailAndPassword` enabled with email verification not required, Google as a social provider with basic scopes only (`openid email profile`), and the Next.js cookie plugin (`nextCookies()`) last in the plugin list.
- Account linking: set `account.accountLinking.disableImplicitLinking = true`. Without it, a stranger could sign up with someone else's email and a password they choose, and a later Google sign-in by the real owner would be merged into that account. With it, a Google sign-in whose email already has a password account is rejected with a clear message ("sign in with your password"). Do not copy rallyhub's `trustedProviders` setting without reviewing it. Deliberate linking by a signed-in user is out of scope for now.
- `src/app/api/auth/[...all]/route.ts`: exports `GET` and `POST` from `toNextJsHandler(auth)`, Node runtime.
- `src/lib/auth-client.ts`: client helpers (`signIn`, `signUp`, `signOut`, `useSession`).
- Tables `User`, `Session`, `Account`, `Verification`: generated by Better Auth's CLI for Prisma and kept as generated. IDs are strings. Application relations are added on `User` without altering the generated auth fields.
- Environment variables: `BETTER_AUTH_SECRET` (high entropy), `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Google authorized redirect URIs: `http://localhost:3000/api/auth/callback/google` and the production URL's equivalent. `trustedOrigins` is narrow (local and production; decide explicitly about Vercel preview URLs).
- Route protection, two layers:
  1. `src/proxy.ts` (beside `src/app`, not inside it) redirects requests without a session cookie from the app routes (`/today`, `/inbox`, `/tasks`, `/calendar`, `/habits`, `/money`) to sign-in. This is only an optimistic redirect.
  2. `requireUser()` reads the real session with `auth.api.getSession({ headers: await headers() })` and is called by every server component, server action and route handler that reads or writes data. Pages and actions redirect to sign-in when it fails; API route handlers return `401` JSON. Wrap only this request-scoped lookup in React `cache()`; never cache session state across requests.
- Public routes: landing, About, sign-in, sign-up.
- Password recovery (no email provider yet): an owner-only, documented procedure. It must set the credential on the correct `Account` row using Better Auth's own supported password-reset or admin API (or the exact configured hashing), then revoke all of that user's sessions. A raw SQL password update is not acceptable because it leaves existing sessions alive. No public reset shortcut.

### Data access rule

- All reads and writes go through server-side functions that take the user id from `requireUser()` and put `userId` in every `where` and every `create`. Child rows (for example `HabitLog`) also carry `userId`.
- Writable fields are allowlisted. Never spread client input into a Prisma call.
- Every referenced id (`listId`, `taskId`, `habitId`, `billId`) is resolved with a lookup that includes the session `userId` before it is connected; a miss is an error, not a silent link. Nested reads and writes are scoped the same way.
- No client component talks to Prisma.
- Every link and nested mutation gets a two-user negative test (user A cannot reference or modify user B's rows).
- Caching: with Next.js `cacheComponents`, request-time auth and user data must sit below `Suspense` (or the feature is disabled for the port). Any persistent data-cache key includes the user id. On the client, TanStack Query keys include the user id (`["tasks", userId, ...]`), and on sign-out or account change the private queries are cancelled and cleared. Test sign-in as A, sign out, sign in as B, and confirm no A data is visible.

### Models

Every model has `id String @id @default(uuid())`, `userId` (relation to `User`, `onDelete: Cascade`), `createdAt @default(now())` and `updatedAt @updatedAt`. Index and constraint details below replace the generic "index on `userId`" and avoid a plain `userId` index where a composite already starts with it.

- `List`: `name`, `color` (hex, validated). Unique (`userId`, `name`). Created per user with Work, Personal, Health, Home.
- `Task`: `title`, `listId?` (set null on list delete), `dueDate` (`@db.Date`, optional), `dueTime` (`Int?`), `doneAt` (`DateTime?`). Rules: `dueTime` is an integer 0 to 1439 and requires `dueDate` (database CHECK plus input validation). Indexes: (`userId`, `dueDate`), (`userId`, `doneAt`), `listId`.
- `Event`: `title`, `startsAt` and `endsAt` (`@db.Timestamptz(3)`), `kind` (enum `EventKind`: `MEETING`, `FOCUS`, `PERSONAL`), `taskId?` (set when a time block was created from a task; set null on task delete). Rule: `startsAt < endsAt` (CHECK). Indexes: (`userId`, `startsAt`), `taskId`.
- `Habit`: `name`, `position` (`Int`), `archivedAt?`. Index (`userId`, `archivedAt`, `position`).
- `HabitLog`: `habitId` (cascade), `date` (`@db.Date`). Unique (`habitId`, `date`); index (`userId`, `date`). A row exists only for days the habit was done.
- `Transaction`: `name`, `category` (enum `Category`: `HOUSING`, `FOOD`, `TRANSPORT`, `FUN`, `HEALTH`, `OTHER`), `amountCents` (`Int`, CHECK > 0, money spent; no refunds or income for now), `occurredOn` (`@db.Date`), `billId?` (unique; present when the transaction came from paying a bill). Index (`userId`, `occurredOn`).
- `Bill`: `name`, `category`, `amountCents` (CHECK > 0), `dueDate` (`@db.Date`), `paidAt` (`Timestamptz(3)?`), `taskId?` (linked "pay this" task; set null on task delete). Indexes: (`userId`, `paidAt`, `dueDate`), `taskId`.
- `Subscription`: `name`, `amountCents` (CHECK > 0), `renewsOn` (`@db.Date`), `interval` (enum `SubscriptionInterval`: `MONTHLY`, `YEARLY`). `renewsOn` is manual and informational for now: nothing advances it or generates bills or transactions. Index (`userId`, `renewsOn`).
- `Preference`: one row per user (unique `userId`): `timeZone` (IANA string, default `UTC`), `theme` (enum `ThemePreference`: `SYSTEM`, `LIGHT`, `DARK`; default `SYSTEM`), `widgetOrder` (`String[]`, default is the explicit default widget order, validated against known widget ids), `monthlyBudgetCents` (`Int`, default 0, CHECK >= 0).

Conventions:
- Money is whole cents in an `Int`.
- Calendar days are `@db.Date`. Across the UI and API boundary they travel as `YYYY-MM-DD` strings, validated as real dates; they are converted through UTC midnight only at the Prisma boundary and never formatted in a local zone (formatting a UTC-midnight `Date` in a western time zone shows the previous day).
- Moments in time are `Timestamptz(3)`, serialized explicitly as UTC ISO strings.
- "Today", month boundaries and streak days are computed in the user's `timeZone` with calendar-day arithmetic, not by adding 24 hours.
- Task wall times (`dueTime`) follow the user's current `timeZone`. When that zone changes, existing wall times are not rewritten. A wall time that does not exist (spring-forward gap) or happens twice (fall-back overlap) is shown as stored; resolution only matters once reminders exist.
- Events are queried by overlap: `startsAt < rangeEnd AND endsAt > rangeStart`. Events that cross midnight display on both days.
- Streaks: if today's habit is not yet done, the streak counts back from yesterday. Logs dated in the future are rejected. Archiving hides a habit without deleting logs; unarchiving restores it. Reordering assigns fresh dense `position` values.
- Derived values (streaks, month spend by category, "Needs action" counts) are computed in queries, not stored.

### Paying a bill

One database transaction that:
1. Claims the bill with a conditional update (`where: { id, userId, paidAt: null }` setting `paidAt = now`) and requires exactly one row updated. Zero rows means already paid or not owned: return a clear "already paid" response and create nothing.
2. Creates the `Transaction` (`billId` set, `occurredOn` = today in the user's zone, same `userId`); the unique `billId` is the backstop against duplicates.
3. Completes the linked task if it belongs to the same user.

### Provisioning a new user

After the user row is created, idempotently create the `Preference` row (server defaults: UTC, `SYSTEM`, default widget order) and the four default lists, either in a Better Auth database hook or by an upsert on first authenticated access. Never overwrite an existing preference on later sign-ins. The browser's IANA time zone is submitted afterwards through an authenticated, validated preference update (a Google callback cannot read it).

### Database connections and migrations (Vercel)

- Runtime: `PrismaPg` uses `DATABASE_URL`, the pooled connection string.
- Migrations: `prisma.config.ts` reads `DIRECT_URL` for the CLI datasource; `dotenv/config` loads local env. `schema.prisma` has no URL. Locally both variables can point at the same database.
- Client generation must work without a database connection (do not make `postinstall` depend on `DIRECT_URL` being set; the builder settles how the config tolerates its absence).
- Configure a shadow database for `migrate dev` if the provider needs one. Run `prisma migrate deploy` against `DIRECT_URL` as a deliberate deploy step, never per request.

### Seed

`prisma/seed.ts` creates the prototype's sample data for a user. Safety rules: it requires an explicit existing user id and an explicit opt-in flag, and it verifies it is talking to a known development database (it never relies on `NODE_ENV` alone and never picks "the first user"). It uses deterministic ids or upserts inside a transaction so a rerun is safe, and documents reset semantics. Prisma 7 needs the seed command configured explicitly. It is separate from deployment migrations.

### Out of scope until later, with where it plugs in

- Email: add `Email` and `ActionItem` (and `Task.sourceEmailId`) in the Gmail-sync migration, plus Gmail scopes requested on the existing Google `Account`. Google keeps the app in Testing mode (up to 100 listed test users; tokens expire after 7 days), so sync must be optional and degrade quietly.
- Reminders: a `Reminder` table (`taskId`, `remindAt`, `sentAt`), an ntfy topic per user in `Preference`, and a cron endpoint called every minute by an external pinger.
- Email provider (for verification, password reset): a later addition; then re-evaluate verification and linking rules.

## Left to the builder

- Exact Better Auth and adapter versions and option names, and confirming the Prisma 7.x pin.
- How `prisma.config.ts` reads `DIRECT_URL` while keeping `prisma generate` working offline.
- Whether provisioning uses a Better Auth hook or first-access upsert.
- Where the data-access functions live, and the Zod (or similar) validation layer.
- Remaining index tuning once real queries exist, and constraint names.
- The sign-in and sign-up page design (match the artifact's look).
- The first migration's name and the seed command.
