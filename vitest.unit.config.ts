import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// Database-free unit config: no .env.test, and any accidental DB import fails fast.
const DB_IMPORT =
  /from\s+["'](?:@\/test\/db|(?:\.\.?\/)+(?:test\/)?db)["']|import\(\s*["'](?:@\/test\/db|\.\/db)["']\)/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

const root = fileURLToPath(new URL(".", import.meta.url));
const dbTests = walk(join(root, "src"))
  .filter((file) => DB_IMPORT.test(readFileSync(file, "utf8")))
  .map((file) => file.slice(root.length));

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(
        new URL("./src/test/server-only.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    fileParallelism: false,
    env: { DATABASE_URL: "", DIRECT_URL: "" },
    exclude: [
      ...configDefaults.exclude,
      ".claude/**",
      // Both import nav-data, which transitively pulls in src/lib/db via server hooks.
      "src/components/fern/app/sign-out.test.ts",
      "src/components/fern/app/sign-out-print.test.ts",
      ...dbTests,
    ],
  },
});
