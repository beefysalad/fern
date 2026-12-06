# Fern

Next.js App Router app with TypeScript, Tailwind CSS, shadcn/ui, Lucide icons,
Framer Motion, TanStack Query, and Prisma ORM for PostgreSQL.

## Development

```sh
npm install
cp .env.example .env
npm run dev
```

The database models, migrations and email/password sign-in are in place. Set
`DATABASE_URL` and `DIRECT_URL` in `.env` to your PostgreSQL connection strings and
run `npx prisma migrate dev`. Prisma 7 reads the datasource URL from
`prisma.config.ts` and connects through the `@prisma/adapter-pg` driver adapter.

What you still need to do for auth (Google sign-in, a browser check, Vercel
deploy) is in [`docs/better-auth-setup.md`](docs/better-auth-setup.md).

## Commands

- `npm run dev`: start development at http://localhost:3000.
- `npm run build`: generate Prisma Client and build for production.
- `npm start`: serve the production build.
- `npm run lint`: run ESLint.
- `npm test`: run the tests. They need a `.env.test` whose `DATABASE_URL` points at a
  database ending in `_test` (for example `fern_test`) with the migrations applied.
- `npm run db:generate`: regenerate Prisma Client after schema changes.
- `npm run db:validate`: validate the schema (requires `DATABASE_URL`).
- `npm run db:migrate`: create and apply development migrations.
- `npm run db:studio`: inspect your configured database.

## Setup locations

- `src/components/providers.tsx`: client-side TanStack Query provider, mounted in
  the root layout.
- `src/lib/db.ts`: shared, server-only Prisma client cached during development.
- `prisma/schema.prisma`: PostgreSQL datasource and client generator.
- `components.json`, `src/lib/utils.ts`, `src/app/globals.css`: shadcn/ui setup.

Generated Prisma files are ignored and regenerated on installation and build.
Import `db` from `@/lib/db` only from server-side code. Add UI components with
`npx shadcn@latest add <component>` when needed.
