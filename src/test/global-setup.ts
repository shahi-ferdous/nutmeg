import postgres from "postgres";
import {
  adminUrlForDatabase,
  baseDatabaseUrl,
  deriveTestUrl,
  TEST_DATABASE_NAME,
} from "./test-db";

/**
 * Recreate the test database and apply migrations before the suite runs.
 *
 * Admin work uses the owner connection; the suite itself connects as the
 * restricted app role so row-level security is actually enforced.
 */
export default async function globalSetup() {
  const admin = postgres(adminUrlForDatabase("postgres"), {
    max: 1,
    prepare: false,
    onnotice: () => {},
  });

  try {
    await admin.unsafe(`drop database if exists "${TEST_DATABASE_NAME}"`);
    await admin.unsafe(`create database "${TEST_DATABASE_NAME}"`);
  } finally {
    await admin.end();
  }

  const { drizzle } = await import("drizzle-orm/postgres-js");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");

  const client = postgres(adminUrlForDatabase(TEST_DATABASE_NAME), {
    max: 1,
    prepare: false,
    onnotice: () => {},
  });

  try {
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  } finally {
    await client.end();
  }

  // Sanity check: refuse to run the suite if the app connection can see
  // everything, which would mean RLS is being bypassed.
  const app = postgres(deriveTestUrl(baseDatabaseUrl()), {
    max: 1,
    prepare: false,
    onnotice: () => {},
  });
  try {
    const rows = await app.unsafe<
      { rolsuper: boolean; rolbypassrls: boolean }[]
    >(
      "select rolsuper, rolbypassrls from pg_roles where rolname = current_user",
    );
    if (rows[0]?.rolsuper || rows[0]?.rolbypassrls) {
      throw new Error(
        "DATABASE_URL connects as a superuser/BYPASSRLS role — row-level security would be skipped. Use the nutmeg_app role.",
      );
    }
  } finally {
    await app.end();
  }
}
