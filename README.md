# Fern

Next.js App Router starter with TypeScript, Tailwind CSS, shadcn/ui, Lucide icons,
Framer Motion, TanStack Query, and Prisma ORM for PostgreSQL.

## Development

```sh
npm install
cp .env.example .env
npm run dev
```

Set `DATABASE_URL` in `.env` to your PostgreSQL connection string before using the
database. No database is provisioned and no application models or migrations are
included. Prisma 7 reads the datasource URL from `prisma.config.ts` and connects
through the `@prisma/adapter-pg` driver adapter (same setup as RallyHub).

## Commands

- `npm run dev`: start development at http://localhost:3000.
- `npm run build`: generate Prisma Client and build for production.
- `npm start`: serve the production build.
- `npm run lint`: run ESLint.
- `npm run db:generate`: regenerate Prisma Client after schema changes.
- `npm run db:validate`: validate the schema (requires `DATABASE_URL`).
- `npm run db:migrate`: create and apply development migrations after adding models.
- `npm run db:studio`: inspect your configured database.

## Setup locations

- `src/components/providers.tsx`: client-side TanStack Query provider, mounted in
  the root layout.
- `src/lib/db.ts`: shared, server-only Prisma client cached during development.
- `prisma/schema.prisma`: PostgreSQL datasource and client generator.
- `components.json`, `src/lib/utils.ts`, `src/app/globals.css`: shadcn/ui setup.

Generated Prisma files are ignored and regenerated on installation and build.
Import `db` from `@/lib/db` only from server-side code. Add UI components with
`npx shadcn@latest add <component>` when needed. No application features are included.
