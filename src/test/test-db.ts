export const TEST_DATABASE_NAME = "nutmeg_test";

/** Swap the database name in a connection string. */
function withDatabase(databaseUrl: string, name: string): string {
  return databaseUrl.replace(/\/[^/?]+(\?.*)?$/, `/${name}$1`);
}

/**
 * The runtime connection for tests. This must be the restricted app role so
 * row-level security is exercised — a superuser would silently bypass it.
 */
export function deriveTestUrl(databaseUrl: string): string {
  return withDatabase(databaseUrl, TEST_DATABASE_NAME);
}

/** Owner connection used to create/drop and migrate the test database. */
export function adminUrl(): string {
  return process.env.DATABASE_ADMIN_URL ?? baseDatabaseUrl();
}

export function adminUrlForDatabase(name: string): string {
  return withDatabase(adminUrl(), name);
}

export function baseDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL ?? "postgres://postgres@localhost:5432/nutmeg_dev"
  );
}
