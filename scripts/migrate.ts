/**
 * Production migration runner (used by the `migrate` compose service).
 *
 * 1. Applies every pending migration as the database owner.
 * 2. Sets the password of the restricted `nutmeg_app` role from APP_DB_PASSWORD.
 *
 * Idempotent: safe to run on every `docker compose up`.
 */
import { execSync } from "node:child_process";
import postgres from "postgres";

const adminUrl = process.env.DATABASE_ADMIN_URL;
const appPassword = process.env.APP_DB_PASSWORD;

if (!adminUrl) {
  console.error("DATABASE_ADMIN_URL is required");
  process.exit(1);
}

execSync("pnpm exec drizzle-kit migrate", { stdio: "inherit" });

async function main() {
  if (!appPassword) {
    console.warn(
      "APP_DB_PASSWORD is not set — leaving the nutmeg_app role password unchanged.",
    );
    return;
  }
  const sql = postgres(adminUrl!, { max: 1, prepare: false });
  try {
    const literal = `'${appPassword.replace(/'/g, "''")}'`;
    await sql.unsafe(`ALTER ROLE nutmeg_app PASSWORD ${literal}`);
    console.log("nutmeg_app role password set.");
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
