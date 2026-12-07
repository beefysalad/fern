# Fern

A calm "life OS" in the browser: tasks, calendar, habits, money and an inbox on one Today page.
Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, Prisma 7 on PostgreSQL,
Better Auth (email and password, plus Google).

## Development

```sh
npm install
cp .env.example .env     # then fill it in, see "Environment variables"
npx prisma migrate dev   # creates the tables in your local database
npm run dev              # http://localhost:3000
```

Prisma 7 reads the database URL for migrations from `prisma.config.ts` and the app connects through
the `@prisma/adapter-pg` driver adapter. `npm run build` fails on purpose when `BETTER_AUTH_SECRET`
or `BETTER_AUTH_URL` is missing.

## Commands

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

## Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime connection. On Vercel/Neon use the **pooled** string. |
| `DIRECT_URL` | Direct (non-pooled) connection for migrations. Optional on Vercel: the Neon integration's `DATABASE_URL_UNPOOLED` is used if this is not set. |
| `BETTER_AUTH_SECRET` | Random secret, `openssl rand -base64 32`. Required. |
| `BETTER_AUTH_URL` | The app's public origin, for example `http://localhost:3000`. Required. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Set both or neither. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Optional Cloudflare Turnstile on email sign-in. Set both or neither. |
| `TMDB_API_KEY` | Optional. A TMDB **v4 read access token** (not the v3 API key), server only, free for personal use: create it at themoviedb.org under Settings > API. Powers movie and series search in the Vault. Without it, typing a title shows "Search is unavailable right now"; saving links and typed text keeps working. |

## Deploying to Vercel

- Set the variables above for Production. Use the pooled string for `DATABASE_URL`.
- `vercel-build` runs `prisma migrate deploy` on **production** deployments only, before `next build`.
  A failed migration fails the build. Preview deployments never migrate,
  so a preview of a branch with a new migration needs its own branch database or a manual
  `prisma migrate deploy` against its database.
- Google redirect URI to register: `https://<your-domain>/api/auth/callback/google`.
- The steps that still need a human (Google console, Turnstile, hosted database) are in
  [`docs/better-auth-setup.md`](docs/better-auth-setup.md).

## Where things live

- `prisma/schema.prisma` and `prisma/migrations`: the database. Raw CHECK constraints are in `prisma/checks.sql`.
- `src/lib/auth.ts`, `src/lib/auth-client.ts`, `src/proxy.ts`, `src/server/session.ts`: authentication.
- `src/server/*.ts`: data access. Every function takes the user id first and scopes every query by it.
- `src/app/actions/*.ts`: server actions. Each calls `requireUser()` and validates input with Zod.
- `src/lib/fern/dates.ts`: calendar-day and time-zone helpers. "Today" always comes from the user's zone.
- Money is stored as integer cents; dates are `YYYY-MM-DD` strings in code.
- The Inbox is still sample content until Gmail sync exists.

Add UI components with `npx shadcn@latest add <component>`.
