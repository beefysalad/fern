# Fern: data model and auth design

Status: draft for owner approval. Date: 2026-12-07.

## Intent

Fern is a "life OS" web app: one Today page that brings together tasks, calendar, habits, money and (later) email. A clickable prototype exists as an artifact and is being ported into this Next.js app. This design covers the database model and sign-in so the ported UI can run on real data.

Real users today: the owner and one friend. Anyone can sign up (no allowlist), but nobody is expected to find the app by accident, so abuse handling is out of scope.

## Goals

- Real persistence for tasks, lists, events, habits, money and preferences, in the local Postgres `fern` database now and a hosted Postgres on Vercel later.
- Sign in with Google, or with email and password.
- Every person only ever sees their own data.
- A schema the prototype's UI can read without contortions (streaks, the 12-week habit grid, month spend by category, "due today").
- A seed script that loads the prototype's sample data for a chosen user, for development.

## Non-goals (decided)

- Teams, orgs, sharing between users, plans or billing. Each Fern is fully separate.
- Invite-only or allowlisted sign-up.
- Rate limiting and abuse handling.
- Push notifications and reminders. A task keeps `dueDate` and optional `dueTime`; a reminder table comes later (ntfy was discussed; scheduling on Vercel would need an external pinger).
- Gmail and Calendar sync, and therefore `Email` and `ActionItem` tables. The Inbox page reads a static sample-data module until then; those tables arrive in the same migration as Gmail sync.
- Recurring tasks, events, bills or subscriptions; tags; income tracking; multi-currency.
- Password reset by email (no email-sending provider yet). Until one exists, a forgotten password is reset by the owner in the database.

## Anti-goals (a failure even if it works)

- Any query that forgets to filter by the signed-in user, so one person's data leaks to the other.
- Money stored as floating point.
- Auth enforced only by a redirect in the proxy (cookie check), with no real session check where data is read.

## Constraints

- Next.js 16 App Router, TypeScript, Prisma 7 with the `@prisma/adapter-pg` driver adapter, Postgres. Same Prisma 7 setup as the rallyhub repo (`prisma.config.ts`, no URL in `schema.prisma`).
- Deployed on Vercel (serverless). Runtime uses a pooled connection string; migrations must run against a direct connection. Exactly how `prisma.config.ts` and env vars express that is for the builder to settle against Prisma 7's docs.
- Auth library: Better Auth (the owner already uses it in rallyhub). Auth table shapes come from Better Auth's own generator, not hand-written.

## Approaches considered

Model scope:
- A. Everything now, including `Email` and `ActionItem`. Inbox reads real tables from day one, but two tables sit empty and their shape is a guess before real Gmail data exists.
- B. Lean now, email later (chosen by the owner). Inbox shows sample data until Gmail sync ships; the email tables are added in that migration.

Sign-in:
- Google only: simplest, and gives Gmail permissions in the same step later.
- Google plus email and password (chosen by the owner): a fallback for anyone without a Google account, at the cost of a little more code and the missing reset flow noted above.

Auth library alternatives (Auth.js, Clerk, Supabase Auth) were set aside: Better Auth keeps users in Fern's own Postgres, costs nothing, and the owner already knows it.

## Design

### Authentication (Better Auth)

- `src/lib/auth.ts`: Better Auth with the Prisma adapter on the existing `db` client, `emailAndPassword` enabled with email verification not required, Google as a social provider with basic scopes only (`openid email profile`). Gmail and Calendar scopes are requested later through a separate consent step.
- `src/app/api/auth/[...all]/route.ts`: the single auth handler. Use Better Auth's Next.js cookie plugin so sign-in from server actions sets cookies.
- `src/lib/auth-client.ts`: client helpers (`signIn`, `signUp`, `signOut`, `useSession`).
- Tables `User`, `Session`, `Account`, `Verification`: generated with Better Auth's CLI for Prisma, then kept as-is. IDs are strings.
- Route protection, two layers:
  1. A Next.js `proxy.ts` that redirects requests without a session cookie from the app routes (`/today`, `/inbox`, `/tasks`, `/calendar`, `/habits`, `/money`) to the sign-in page. This is only an optimistic redirect.
  2. A server helper `requireUser()` that reads the real session via Better Auth and is called by every server component, server action and route handler that reads or writes data. It returns the user id or redirects.
- Public routes: landing, About, sign-in, sign-up.

### Data access rule

All reads and writes go through server-side functions that take the user id from `requireUser()` and put `userId` in every `where` and every `create`. Child records (for example `HabitLog`) also carry `userId` directly so each can be filtered without a join. No client component talks to Prisma.

### Models

Every model below has `id String @id @default(uuid())`, `userId` (relation to `User`, `onDelete: Cascade`), `createdAt` and `updatedAt`, plus an index starting with `userId`. Not repeated per model.

- `List`: `name`, `color` (hex). Unique on (`userId`, `name`). Seeded per user with Work, Personal, Health, Home.
- `Task`: `title`, `listId?` (set null on list delete), `dueDate` (`@db.Date`, optional), `dueTime` (`Int`, optional, minutes after midnight in the user's time zone, matching the prototype), `doneAt` (`DateTime?`; done means not null). Indexes on (`userId`, `dueDate`) and (`userId`, `doneAt`).
- `Event`: `title`, `startsAt` and `endsAt` (`DateTime`, stored UTC), `kind` (enum `EventKind`: `MEETING`, `FOCUS`, `PERSONAL`), `taskId?` (set when a time block was created from a task; set null on task delete).
- `Habit`: `name`, `position` (`Int`, for ordering), `archivedAt?`.
- `HabitLog`: `habitId` (cascade), `date` (`@db.Date`). Unique on (`habitId`, `date`). A row exists only for days the habit was done; streaks and the 12-week grid are computed from these rows.
- `Transaction`: `name`, `category` (enum `Category`: `HOUSING`, `FOOD`, `TRANSPORT`, `FUN`, `HEALTH`, `OTHER`), `amountCents` (`Int`, positive means money spent), `occurredOn` (`@db.Date`). Index on (`userId`, `occurredOn`).
- `Bill`: `name`, `category`, `amountCents`, `dueDate` (`@db.Date`), `paidAt?`, `taskId?` (the linked "pay this" task; set null on delete). Paying a bill sets `paidAt`, creates a `Transaction`, and completes the linked task, all in one database transaction.
- `Subscription`: `name`, `amountCents`, `renewsOn` (`@db.Date`), `interval` (enum: `MONTHLY`, `YEARLY`).
- `Preference`: one row per user (unique `userId`): `timeZone` (IANA string, default from the browser at first sign-in), `theme` (enum `SYSTEM`, `LIGHT`, `DARK`), `widgetOrder` (`String[]`), `monthlyBudgetCents` (`Int`, default 0).

Rules of thumb used above:
- Money is whole cents in an `Int`.
- Calendar days are `@db.Date`; moments in time are UTC `DateTime`; "today" is always computed in the user's `timeZone`.
- Anything derived (streaks, month spend by category, "Needs action" counts) is computed in queries, not stored.

### Seed

`prisma/seed.ts`: given a user id (or the first user), creates the four lists and the prototype's sample tasks, events, habits with about 84 days of logs, transactions, bills, subscriptions and preferences. Development only; guarded so it never runs against production.

### Out of scope until later, with where it plugs in

- Email: add `Email` and `ActionItem` (and `Task.sourceEmailId`) in the Gmail-sync migration, plus requesting Gmail scopes on the existing Google `Account`. Google keeps the app in Testing mode (up to 100 listed test users, tokens expire after 7 days), so sync must be optional and degrade quietly.
- Reminders: a `Reminder` table (`taskId`, `remindAt`, `sentAt`), an ntfy topic per user in `Preference`, and a cron endpoint called every minute by an external pinger.

## Left to the builder

- Exact Better Auth and adapter package names, versions and option names (check rallyhub's `package.json` and the current docs).
- The Prisma 7 config for pooled runtime vs direct migration connections on Vercel.
- Whether `requireUser()` is wrapped in React `cache()` and where the data-access functions live.
- Index details beyond those listed, constraint names, and the sign-in page design (it should match the artifact's look).
- The first migration's name and how the seed is run (`prisma db seed` or an npm script).

## Self-review notes (reading as the builder)

Gaps noticed and settled here, marked as my calls for the owner to check:
- Dropped a separate `Budget` table; the monthly budget lives on `Preference`.
- Chose `dueTime` as minutes-after-midnight `Int` to match the prototype rather than a timestamp, which avoids time-zone shifts for "due Friday 9 AM".
- Email verification is off for password sign-up, because there is no mail provider; the cost is that anyone can claim any email address. Accepted for a two-person app.
- Habit logs store only completed days (no "missed" rows).
