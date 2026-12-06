# Fern Data Model and Auth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Fern's in-memory prototype state and fake sign-in with a real Postgres data model and working Better Auth (Google plus email and password), then move each app view onto real, per-user data.

**Architecture:** Prisma 7 models (spec "Models") in the local `fern` database, with CHECK constraints added by hand in the migration SQL. Better Auth sits on the same `db` client. Every read and write goes through server functions in `src/server/` that take the user id from `requireUser()`. The UI keeps its current look; its client store is replaced by TanStack Query plus server actions, with every query key carrying the user id.

**Tech Stack:** Next.js 16 (App Router, `cacheComponents` on, `proxy.ts`), TypeScript, Prisma 7 + `@prisma/adapter-pg`, Postgres, Better Auth + `@better-auth/prisma-adapter`, TanStack Query, Vitest, Zod.

**Spec:** `docs/superpowers/specs/2026-12-07-fern-data-model-and-auth-design.md` (approved revision 2). It is authoritative for every field, index, constraint and rule; this plan adds file layout, names, signatures and tests.

## Global Constraints

- `AGENTS.md`: this Next.js has breaking changes. Read the relevant guide in `node_modules/next/dist/docs/` before writing code that touches routing, caching, `proxy`, `headers()` or server actions.
- Prisma, `@prisma/client` and `@prisma/adapter-pg` stay pinned to a compatible 7.x (currently 7.10.1). Do not run `npm install prisma@latest`.
- `schema.prisma` has no datasource URL. `prisma.config.ts` supplies it. Runtime uses `DATABASE_URL` (pooled). CLI and migrations use `DIRECT_URL`. `prisma generate` must work with neither variable set.
- Money is whole cents in an `Int`. Calendar days cross the UI/API boundary as `YYYY-MM-DD` strings. Moments are `Timestamptz(3)` and serialized as UTC ISO strings. "Today" is computed in the user's `Preference.timeZone`.
- Every model has `id String @id @default(uuid())`, `userId` with `onDelete: Cascade`, `createdAt @default(now())`, `updatedAt @updatedAt`.
- No client component imports Prisma. Writable fields are allowlisted; client input is never spread into a Prisma call. Every referenced id is looked up with the session `userId` before it is connected.
- Auth: `account.accountLinking.disableImplicitLinking = true`; Google scopes are `openid email profile` only; `nextCookies()` is the last plugin. Do not copy rallyhub's `trustedProviders`.
- Commits carry no tool attribution trailer (a repo hook rejects it).

## Review Focus

Failure modes the spec implies that no feature task would otherwise test, most likely first:

1. Someone signs up with a password for an email, then the real owner signs in with Google using that email: no merge, a clear "sign in with your password" message, and no session for the Google attempt. Covered in Task 4.
2. A signed-out request to a data API route returns `401` JSON; a signed-out page request redirects to `/auth`. Covered in Task 5.
3. User A signs out and user B signs in in the same browser: no A data is visible from the TanStack Query cache. Covered in Task 6.
4. Two simultaneous "pay bill" requests: exactly one `Transaction`, the second gets "already paid". Covered in Task 11.
5. A date like `2026-03-08` and a user in `America/Los_Angeles` near midnight: due-today, month boundaries and streaks still use the user's calendar day and never shift a day. Covered in Task 7.
6. A second sign-in for an existing user never overwrites their saved preferences or recreates deleted lists. Covered in Task 3.

---

## Phase 1: Database models and working auth

Ownership: Tasks 1 to 4 are handed to Codex (tab t60) as two handoffs: Tasks 1-2 together, then Tasks 3-4. Claude reviews each handoff's diff and test output before the next starts. Tasks 5 and 6 are done by Claude and can run alongside Task 4 because they depend only on the `authClient` and `auth` interfaces below.

### Task 1: Test harness and test database

**Files:**
- Create: `vitest.config.ts`, `src/test/db.ts`, `.env.test` (git-ignored), `src/test/db.test.ts`
- Modify: `package.json` (scripts `test`, `test:watch`; dev deps `vitest`, `zod` is a normal dep)

**Interfaces:**
- Produces: `testDb: PrismaClient` (connected to `fern_test`), `resetDb(): Promise<void>` (truncates every table, `RESTART IDENTITY CASCADE`), `makeUser(overrides?: { email?: string; name?: string }): Promise<{ id: string; email: string }>` (inserts a `User` row only; no provisioning).

- [ ] **Step 1: Create the `fern_test` database** (`createdb -h localhost fern_test`) and `.env.test` with `DATABASE_URL` and `DIRECT_URL` pointing at it. `src/test/db.ts` refuses to run unless the database name ends in `_test`.
- [ ] **Step 2: Write `src/test/db.test.ts`** asserting `resetDb()` empties `User` after `makeUser()`, and that importing the helper with a `DATABASE_URL` not ending in `_test` throws.
- [ ] **Step 3: Run `npm test -- src/test/db.test.ts`.** Expected: FAIL (helpers missing).
- [ ] **Step 4: Implement the helpers and `vitest.config.ts`** (`environment: "node"`, loads `.env.test`, `@/` alias to `src/`, `fileParallelism: false` because tests share one database).
- [ ] **Step 5: Run it again.** Expected: PASS.
- [ ] **Step 6: Commit** `test: add vitest harness and fern_test database helpers`.

### Task 2: Application models and migration (Codex)

**Files:**
- Modify: `prisma/schema.prisma`, `prisma.config.ts`, `.env.example`, `package.json` (pin check)
- Create: `prisma/migrations/<timestamp>_app_models/migration.sql`, `src/server/constraints.test.ts`

**Interfaces:**
- Produces: Prisma models `List, Task, Event, Habit, HabitLog, Transaction, Bill, Subscription, Preference`; enums `EventKind {MEETING FOCUS PERSONAL}`, `Category {HOUSING FOOD TRANSPORT FUN HEALTH OTHER}`, `SubscriptionInterval {MONTHLY YEARLY}`, `ThemePreference {SYSTEM LIGHT DARK}`; all with the fields, relations, uniques and indexes listed in the spec's "Models". The `User` model gains back-relations only. Auth tables arrive in Task 3, so Task 2 declares a minimal `User` (`id`, `name`, `email @unique`, `emailVerified`, `image`, timestamps) that Task 3 replaces with the generated one.

- [ ] **Step 1: Write `src/server/constraints.test.ts`** (names and assertions, one `it` each), using `makeUser` and `testDb`:
  - `rejects dueTime without dueDate`, `rejects dueTime 1440`, `rejects dueTime -1`
  - `rejects event with startsAt >= endsAt`
  - `rejects transaction with amountCents 0`, same for `Bill` and `Subscription`
  - `rejects negative monthlyBudgetCents`
  - `rejects a second HabitLog for the same habit and date`
  - `rejects a second Transaction with the same billId`
  - `rejects a second Preference for the same user`
  - `deleting a user removes all of their rows` (create one row in every model, delete the user, expect zero left)
  - `deleting a list nulls Task.listId` and `deleting a task nulls Event.taskId and Bill.taskId`
- [ ] **Step 2: Run `npm test -- src/server/constraints.test.ts`.** Expected: FAIL (models missing).
- [ ] **Step 3: Write the models** exactly as in the spec. `prisma.config.ts`: `datasource.url` reads `DIRECT_URL` and falls back to `DATABASE_URL`; `dotenv/config` loads env; keep generation working with neither set (use a placeholder only inside the config, never in the schema).
- [ ] **Step 4: Create the migration** with `npx prisma migrate dev --create-only --name app_models`, append the CHECK constraints from the spec as raw SQL (`dueTime` range and requires `dueDate`, `startsAt < endsAt`, amounts `> 0`, budget `>= 0`, hex color on `List.color`), then apply it to `fern` and to `fern_test` (`prisma migrate deploy` with `.env.test`).
- [ ] **Step 5: Run the test file again, then `npm run build`.** Expected: all PASS, build succeeds.
- [ ] **Step 6: Commit** `feat(db): add application models and constraints`.

### Task 3: Better Auth tables and user provisioning (Codex)

**Files:**
- Modify: `prisma/schema.prisma` (generated auth models), `package.json`, `.env.example` (add `DIRECT_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`)
- Create: `prisma/migrations/<timestamp>_auth_tables/migration.sql`, `src/server/provision.ts`, `src/server/provision.test.ts`

**Interfaces:**
- Produces: models `User, Session, Account, Verification` as generated by Better Auth's CLI (string ids), with the Task 2 application relations added to `User` without editing generated fields.
- Produces: `provisionUser(userId: string): Promise<void>` in `src/server/provision.ts`. Idempotent. Creates the `Preference` row (`timeZone "UTC"`, `theme SYSTEM`, `widgetOrder` = `DEFAULT_ORDER` from `src/lib/fern/data.ts`, budget 0) and the four lists Work `#2383e2`, Personal `#9065b0`, Health `#0f7b6c`, Home `#d9730d`, only if the user has no `Preference` row yet.
- Produces: `updateTimeZone(userId: string, timeZone: string): Promise<void>` in `src/server/preferences.ts`, validating the IANA zone with `Intl.supportedValuesOf("timeZone")` or `new Intl.DateTimeFormat(undefined, { timeZone })`.

- [ ] **Step 1: Write `src/server/provision.test.ts`:**
  - `creates preference and four lists for a new user`
  - `is idempotent when run twice`
  - `does not overwrite an existing preference` (set theme DARK, run again, still DARK)
  - `does not recreate a list the user deleted` (delete "Home", run again, still three lists)
  - `rejects an invalid time zone` (`updateTimeZone(id, "Mars/Base")` throws)
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Generate the auth models** with Better Auth's Prisma CLI, merge into `schema.prisma`, migrate `fern` and `fern_test`.
- [ ] **Step 4: Implement `provisionUser` and `updateTimeZone`.**
- [ ] **Step 5: Run `npm test` and `npm run build`.** Expected: all PASS.
- [ ] **Step 6: Commit** `feat(auth): add Better Auth tables and user provisioning`.

### Task 4: Better Auth server, route handler and client (Codex)

**Files:**
- Create: `src/lib/auth.ts`, `src/app/api/auth/[...all]/route.ts`, `src/lib/auth-client.ts`, `src/lib/auth.test.ts`
- Modify: `.env` (local only: generated `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=http://localhost:3000`; Google keys stay empty until the owner supplies them)

**Interfaces:**
- Produces: `auth` (the `betterAuth` instance) exported from `src/lib/auth.ts`: `prismaAdapter(db, { provider: "postgresql" })`, `emailAndPassword: { enabled: true, minPasswordLength: 8, requireEmailVerification: false }`, Google provider read from env (omitted from config when the keys are missing so tests and local email sign-in still work), `account.accountLinking.disableImplicitLinking: true`, `trustedOrigins: [BETTER_AUTH_URL]`, `databaseHooks.user.create.after` calling `provisionUser(user.id)`, `nextCookies()` last.
- Produces: `authClient` from `src/lib/auth-client.ts` (`createAuthClient()`), used as `authClient.signUp.email({ email, password, name })`, `authClient.signIn.email({ email, password })`, `authClient.signIn.social({ provider: "google", callbackURL: "/today" })`, `authClient.signOut()`, `authClient.useSession()`.
- Produces: `GET` and `POST` from `toNextJsHandler(auth)`, `export const runtime = "nodejs"`.

- [ ] **Step 1: Write `src/lib/auth.test.ts`** calling `auth.api` directly against `fern_test`:
  - `email sign-up creates a user and provisions preference and four lists`
  - `sign-in with the right password returns a session; wrong password fails`
  - `rejects passwords shorter than 8 characters`
  - `a second sign-up with the same email fails`
  - `implicit linking is disabled`: create a password user for `a@x.com`, then simulate a Google account callback for the same email (insert-free path via Better Auth's `internalAdapter` or the social callback with a stubbed profile); expect no `Account` row with `providerId "google"` attached to that user and no session returned
  - `signOut revokes the session` (getSession returns null afterwards)
- [ ] **Step 2: Run `npm test -- src/lib/auth.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement the three files** per the Interfaces block, following the Better Auth Next.js integration docs for the pinned version.
- [ ] **Step 4: Run `npm test` and `npm run build`.** Expected: PASS. Then start `npm run dev` and `curl -s localhost:3000/api/auth/ok` returns a success JSON.
- [ ] **Step 5: Commit** `feat(auth): Better Auth server, route handler and client`.

### Task 5: Session helpers and route protection

**Files:**
- Create: `src/server/session.ts`, `src/server/session.test.ts`, `src/proxy.ts`
- Modify: `src/app/(app)/layout.tsx`

**Interfaces:**
- Consumes: `auth` (Task 4).
- Produces in `src/server/session.ts`:
  - `type SessionUser = { id: string; email: string; name: string }`
  - `getSessionUser(): Promise<SessionUser | null>`: reads `auth.api.getSession({ headers: await headers() })`; wrapped in React `cache()`; never cached across requests.
  - `requireUser(): Promise<SessionUser>`: `redirect("/auth")` when there is no session.
  - `unauthorized(): Response`: `401` with JSON `{ error: "unauthorized" }`.
- Produces: `src/proxy.ts` redirecting cookie-less requests for `/today /inbox /tasks /calendar /habits /money` to `/auth` (matcher limited to those paths). It is only an optimistic redirect.

- [ ] **Step 1: Write `src/server/session.test.ts`:** `getSessionUser returns null without a cookie`, `returns the user with a valid session cookie`, `unauthorized() is status 401 with JSON error`. Add a proxy test that calls `proxy(new NextRequest(...))` and expects a redirect to `/auth` for `/today` without the cookie and no redirect for `/` and `/about`.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement the helpers and `proxy.ts`.** With `cacheComponents` on, `(app)/layout.tsx` renders a `<Suspense>` boundary and calls `requireUser()` inside a child server component so request-time access sits below it. Read the Next.js cache-components and `proxy` docs in `node_modules/next/dist/docs/` first.
- [ ] **Step 4: Run `npm test`, `npm run build`.** Expected: PASS, no "blocking route" build error.
- [ ] **Step 5: Commit** `feat(auth): session helpers and proxy redirect`.

### Task 6: Real sign-in UI, sign-out, and cache isolation

**Files:**
- Modify: `src/components/fern/auth/auth-page.tsx`, `src/components/fern/app/shell.tsx` (sign-out control and the signed-in user's name), `src/components/providers.tsx`, `src/app/auth/page.tsx`
- Create: `src/components/query-keys.ts`, `src/components/query-keys.test.ts`, `src/lib/fern/time-zone-sync.tsx`

**Interfaces:**
- Consumes: `authClient` (Task 4), `updateTimeZone` (Task 3).
- Produces: `qk` in `src/components/query-keys.ts`: `qk.tasks(userId)`, `qk.lists(userId)`, `qk.events(userId, range)`, `qk.habits(userId)`, `qk.money(userId, month)`, `qk.preferences(userId)`; every key's first two elements are `[domain, userId]`.
- Produces: `signOutAndClear(queryClient: QueryClient): Promise<void>`: cancels in-flight queries, calls `authClient.signOut()`, then `queryClient.clear()`.
- Produces: `<TimeZoneSync />`: on first signed-in render, if `Preference.timeZone` is `"UTC"`, calls a server action that runs `updateTimeZone` with `Intl.DateTimeFormat().resolvedOptions().timeZone`.

- [ ] **Step 1: Write `src/components/query-keys.test.ts`:** `every key starts with its domain then the user id`; `keys for two users never collide`; `signOutAndClear cancels queries, signs out and clears the cache` (QueryClient with a seeded `qk.tasks("A")` entry, stubbed `authClient.signOut`; afterwards `getQueryData` is undefined and the stub was called once).
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement `qk` and `signOutAndClear`.**
- [ ] **Step 4: Replace the fake `finish()` in `auth-page.tsx`** with real calls: sign-up and sign-in use `authClient`, Google uses `signIn.social`. Map errors to the existing `FieldError` slots: wrong credentials, duplicate email ("An account with this email already exists. Sign in with your password instead."), password too short. Keep the current markup, classes and motion exactly. A signed-in visitor opening `/auth` is redirected to `/today`.
- [ ] **Step 5: Add a Sign out item to the shell** that calls `signOutAndClear` and navigates to `/`.
- [ ] **Step 6: Manual check** in the browser: sign up with email and password, land on `/today`, reload (still signed in), sign out (back on `/`, `/today` redirects to `/auth`), sign in as a second user and confirm nothing from the first is shown. Report what was and was not verified.
- [ ] **Step 7: Commit** `feat(auth): real sign-in UI, sign-out and per-user query keys`.

**Phase 1 exit check (Claude runs):** `npm test`, `npm run lint`, `npm run build` all pass; the manual flow in Task 6 works with email and password; Google sign-in works once the owner has added Google client credentials (the owner creates the OAuth client and adds `http://localhost:3000/api/auth/callback/google` as a redirect URI). Codex's diffs reviewed against the spec before Phase 2 starts.

---

## Phase 2: Move each view onto real data

Each task replaces one slice of `src/components/fern/store.tsx` (435 lines) with server functions in `src/server/<domain>.ts` (each takes `userId` first, scopes every query by it, and returns plain JSON-safe values), server actions in `src/app/actions/<domain>.ts` (call `requireUser()`, validate with Zod, allowlist fields), and TanStack Query hooks keyed with `qk`. The visual output must not change. Every task starts with a two-user negative test: user A cannot read, link to or modify user B's rows through any function it adds.

### Task 7: Dates, time zones and preferences

**Files:** Create `src/lib/fern/dates.ts`, `src/lib/fern/dates.test.ts`, `src/server/preferences.ts`; modify the shell to read theme and widget order from `Preference`.
**Interfaces:**
- Produces: `todayIn(tz: string, now?: Date): string` (YYYY-MM-DD), `addDays(ymd: string, n: number): string`, `monthRange(ymd: string): { start: string; end: string }`, `toDbDate(ymd: string): Date` (UTC midnight, throws on invalid dates), `fromDbDate(d: Date): string` (reads UTC parts), `dayRangeUtc(ymd: string, tz: string): { start: Date; end: Date }`.
- Produces: `getPreferences(userId)`, `savePreferences(userId, input: { theme?; widgetOrder?; monthlyBudgetCents? })` with widget ids validated against `DEFAULT_ORDER`.

- [ ] Tests: `todayIn at 23:30 and 00:30 local in America/Los_Angeles and Pacific/Auckland`, `round trip toDbDate/fromDbDate never shifts a day`, `rejects 2026-02-30`, `dayRangeUtc across the March 2026 spring-forward day is 23 hours`, `monthRange handles December and leap-year February`, `widgetOrder with an unknown id is rejected`. Run to fail, implement, run to pass, commit `feat: date helpers and preferences`.

### Task 8: Lists and tasks

**Files:** Create `src/server/tasks.ts`, `src/server/tasks.test.ts`, `src/app/actions/tasks.ts`; modify the Tasks view, the Today "Focus" widget and sidebar counts.
**Interfaces:**
- Produces: `listTasks(userId)`, `createTask(userId, input: { title: string; listId?: string; dueDate?: string; dueTime?: number })`, `setTaskDone(userId, taskId, done: boolean)`, `deleteTask(userId, taskId)`, `listLists(userId)`. Quick capture still uses `parse` from `src/lib/fern/utils.ts` on the client; the server validates the parsed result, not the raw text.

- [ ] Tests: create with a `listId` owned by another user fails; `dueTime` without `dueDate` fails; done and undone round trip; overdue/today/upcoming grouping by the user's calendar day. Run, implement, run, commit `feat(tasks): persist tasks and lists`.

### Task 9: Calendar events and time blocks

**Files:** Create `src/server/events.ts`, `src/server/events.test.ts`, `src/app/actions/events.ts`; modify the Calendar view and Today schedule.
**Interfaces:**
- Produces: `listEvents(userId, range: { from: Date; to: Date })` (overlap query `startsAt < to AND endsAt > from`), `saveEvent(userId, input)`, `deleteEvent(userId, id)`, `blockTimeForTask(userId, taskId): Promise<Event>` (next free 30-minute slot today in the user's zone, links `taskId`).

- [ ] Tests: overlap query includes an event crossing midnight on both days; `startsAt >= endsAt` rejected; `blockTimeForTask` on another user's task fails and picks a free slot; deleting the task keeps the event with `taskId` null. Commit `feat(calendar): persist events and time blocks`.

### Task 10: Habits

**Files:** Create `src/server/habits.ts`, `src/server/habits.test.ts`, `src/app/actions/habits.ts`; modify the Habits view and Today widget.
**Interfaces:**
- Produces: `listHabits(userId, today: string)` returning each habit with an 84-day boolean array, `streak`, `best`; `toggleHabitDay(userId, habitId, ymd)` (rejects future dates), `createHabit(userId, name)`, `archiveHabit(userId, id)`, `reorderHabits(userId, ids: string[])`.

- [ ] Tests: streak counts back from yesterday when today is not done; future date rejected; another user's `habitId` rejected; archive hides but keeps logs; reorder assigns dense positions. Commit `feat(habits): persist habits and logs`.

### Task 11: Money and bill payment

**Files:** Create `src/server/money.ts`, `src/server/money.test.ts`, `src/app/actions/money.ts`; modify the Money view and Today widget.
**Interfaces:**
- Produces: `listMoney(userId, month: string)`, `addExpense(userId, input: { name; category; amountCents; occurredOn })`, `payBill(userId, billId): Promise<{ status: "paid" | "already_paid" }>`.
- `payBill` follows the spec's "Paying a bill": conditional `updateMany({ where: { id, userId, paidAt: null } })` requiring count 1, then the `Transaction` with `billId`, then completes the same-user linked task, all in one `db.$transaction`.

- [ ] Tests: `payBill twice sequentially returns already_paid and creates one transaction`; `ten concurrent payBill calls create exactly one transaction`; paying another user's bill changes nothing; the linked task is completed; month spend by category uses the user's month boundaries. Commit `feat(money): persist money and idempotent bill payment`.

### Task 12: Inbox sample data, seed script, and deploy config

**Files:** Create `prisma/seed.ts`, `src/server/seed.test.ts`; modify `package.json` (`prisma.seed` command and `db:seed` script), `prisma.config.ts` (seed entry if required by Prisma 7), `.env.example`, `README.md`; modify the Inbox view to read from `src/lib/fern/data.ts` sample emails only.
**Interfaces:**
- Produces: `seedUser(client: PrismaClient, userId: string): Promise<void>`: deterministic ids, upserts, one transaction, creates the prototype's tasks, events, habits with about 84 days of logs, transactions, bills, subscriptions and preferences.
- CLI: `npm run db:seed -- --user <id> --yes-seed-dev`. It refuses without both flags, refuses unless the connected database name is `fern` or ends in `_dev` or `_test`, and never picks a user itself.

- [ ] Tests: seeding twice yields identical row counts; seeding a user does not touch another user's rows; the CLI guard rejects a missing flag and a production-looking database name. Commit `feat: seed script and sample inbox`.
- [ ] Add a README section for Vercel: `DATABASE_URL` is the pooled string, `DIRECT_URL` the direct one, `prisma migrate deploy` runs as a deploy step, all auth env vars listed, Google redirect URI for the production URL.

**Phase 2 exit check:** `npm test`, `npm run lint`, `npm run build` pass; a manual walkthrough of every view as two different users shows no shared data; the artifact comparison still holds visually.

---

## Self-review

- **Spec coverage:** auth setup, linking, route protection, recovery (documented, Task 12 README), data-access rule, all nine models, constraints and indexes (Task 2), provisioning (Task 3), paying a bill (Task 11), dates (Task 7), pooled/direct connections (Task 2, 12), seed rules (Task 12), cache isolation (Task 6). Out-of-scope items (Gmail, reminders, email provider) have no tasks, as the spec says.
- **Gap noted:** the spec's owner-only password recovery procedure is written as a README section in Task 12; a scripted tool for it is not planned.
- **Types:** `SessionUser`, `qk`, `provisionUser`, `updateTimeZone`, date helper names and `payBill`'s return shape are used with the same names wherever they appear.
