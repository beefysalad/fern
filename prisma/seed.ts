import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { parseSeedArgs } from "../src/server/seed-guard";
import { seedUser } from "../src/server/seed";

/**
 * Dev-only: fills one existing account with the prototype's sample content.
 *   npm run db:seed -- --user <user id> --yes-seed-dev
 * Refuses unless both flags are given and the database is "fern" or ends in _dev or _test.
 */
async function main() {
  const { userId, databaseName } = parseSeedArgs(process.argv.slice(2), process.env.DATABASE_URL);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  try {
    await seedUser(client, userId);
    console.log(`Seeded user ${userId} in database "${databaseName}".`);
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
