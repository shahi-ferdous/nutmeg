import postgres from "postgres";
import { adminUrlForDatabase, TEST_DATABASE_NAME } from "./test-db";

/**
 * Owner connection for the test harness.
 *
 * Needed because the application role deliberately lacks privileges the tests
 * must exercise: TRUNCATE between tests, and INSERT into `platform_admin`
 * (which the web app can never do — that is the point).
 */
export const ownerDb = postgres(adminUrlForDatabase(TEST_DATABASE_NAME), {
  max: 1,
  prepare: false,
  onnotice: () => {},
});

export async function truncateAll(): Promise<void> {
  await ownerDb.unsafe(
    'truncate table "workspace", "user", platform_admin, platform_audit_log, platform_setting restart identity cascade',
  );
}

/** Mirrors what `pnpm admin:grant` does, minus the CLI. */
export async function grantPlatformAdmin(userId: string): Promise<void> {
  await ownerDb`insert into platform_admin (user_id) values (${userId})
    on conflict do nothing`;
}

export async function closeOwnerDb(): Promise<void> {
  await ownerDb.end();
}
