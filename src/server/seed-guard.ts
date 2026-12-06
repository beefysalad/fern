/** Safety checks for the dev seed script. It must never run against a production-looking database. */

export function databaseNameOf(databaseUrl: string): string {
  return decodeURIComponent(new URL(databaseUrl).pathname.slice(1));
}

export function isSeedableDatabase(name: string): boolean {
  return name === "fern" || name.endsWith("_dev") || name.endsWith("_test");
}

/** Returns the user id to seed, or throws a message explaining what to fix. Never picks a user itself. */
export function parseSeedArgs(argv: string[], databaseUrl: string | undefined): { userId: string; databaseName: string } {
  if (!argv.includes("--yes-seed-dev")) throw new Error("Refusing to seed: pass --yes-seed-dev to confirm this is a development database.");
  const i = argv.indexOf("--user");
  const userId = i >= 0 ? argv[i + 1] : undefined;
  if (!userId || userId.startsWith("--")) throw new Error("Refusing to seed: pass --user <id>. The script never picks a user itself.");
  if (!databaseUrl) throw new Error("Refusing to seed: DATABASE_URL is not set.");
  const databaseName = databaseNameOf(databaseUrl);
  if (!isSeedableDatabase(databaseName)) {
    throw new Error(`Refusing to seed database "${databaseName}": only "fern" or names ending in _dev or _test are allowed.`);
  }
  return { userId, databaseName };
}
