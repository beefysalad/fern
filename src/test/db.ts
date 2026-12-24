import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) throw new Error("Test DATABASE_URL must name a database ending in _test");

const databaseName = decodeURIComponent(new URL(databaseUrl).pathname.slice(1));
if (!databaseName.endsWith("_test")) {
  throw new Error("Test DATABASE_URL must name a database ending in _test");
}

export const testDb = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

export async function resetDb(): Promise<void> {
  const tables = await testDb.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_catalog.pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (!tables.length) return;

  // Identifiers come only from the database catalog; quote embedded quotes too.
  const names = tables.map(({ tablename }) => `"public"."${tablename.replaceAll('"', '""')}"`);
  await testDb.$executeRawUnsafe(`TRUNCATE TABLE ${names.join(", ")} RESTART IDENTITY CASCADE`);
}

export async function makeUser(
  overrides: { email?: string; name?: string } = {},
): Promise<{ id: string; email: string }> {
  return testDb.user.create({
    data: {
      id: randomUUID(),
      name: overrides.name ?? "Test User",
      email: overrides.email ?? `${randomUUID()}@fern.test`,
      emailVerified: false,
    },
    select: { id: true, email: true },
  });
}

/** Names a stored ticket the way a page does, whoever owns it. */
export async function exactTicket(number: number, key = "FERN") {
  const row = await testDb.ticket.findFirst({ where: { number, project: { key } }, select: { id: true } });
  return { key, number, id: row?.id ?? "none" };
}

/** Names a stored project the way a page does, whoever owns it. */
export async function exactProject(key = "FERN") {
  const row = await testDb.project.findFirst({ where: { key }, select: { id: true } });
  return { key, id: row?.id ?? "none" };
}
