import { defineConfig } from "drizzle-kit";

/**
 * Migrations run as the database owner, which is why they use
 * DATABASE_ADMIN_URL. The application itself connects with DATABASE_URL as the
 * restricted `nutmeg_app` role so row-level security is actually enforced.
 */
export default defineConfig({
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: (process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL)!,
  },
  strict: true,
  verbose: true,
});
