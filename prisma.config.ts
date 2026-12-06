import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Client generation needs no connection; database commands still need a real URL.
    // Migrations need a DIRECT (non-pooled) connection. DIRECT_URL is ours; the Neon Vercel
    // integration provides DATABASE_URL_UNPOOLED / POSTGRES_URL_NON_POOLING for the same thing.
    url:
      process.env.DIRECT_URL ??
      process.env.DATABASE_URL_UNPOOLED ??
      process.env.POSTGRES_URL_NON_POOLING ??
      process.env.DATABASE_URL ??
      "",
  },
});
