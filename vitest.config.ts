import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import {
  adminUrlForDatabase,
  baseDatabaseUrl,
  deriveTestUrl,
  TEST_DATABASE_NAME,
} from "./src/test/test-db";

const testDatabaseUrl = deriveTestUrl(baseDatabaseUrl());

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["src/**/*.test.ts"],
    globalSetup: ["./src/test/global-setup.ts"],
    setupFiles: ["./src/test/setup.ts"],
    fileParallelism: false,
    hookTimeout: 60_000,
    testTimeout: 60_000,
    env: {
      DATABASE_URL: testDatabaseUrl,
      DATABASE_ADMIN_URL: adminUrlForDatabase(TEST_DATABASE_NAME),
      BETTER_AUTH_SECRET:
        "test-secret-value-that-is-long-enough-for-validation",
      BETTER_AUTH_URL: "http://localhost:3000",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      NODE_ENV: "test",
      // Fake R2 credentials so the storage layer is "configured". The S3 client
      // and presigner are mocked per test file, so nothing leaves the process.
      R2_ACCOUNT_ID: "test-account",
      R2_ACCESS_KEY_ID: "test-key-id",
      R2_SECRET_ACCESS_KEY: "test-secret",
      R2_BUCKET: "test-bucket",
      MAX_MEMBERS_PER_WORKSPACE: "15",
      MAX_UPLOAD_BYTES: String(5 * 1024 * 1024),
    },
    alias: {
      // `server-only` is a marker for the React server runtime and throws when
      // imported in a plain Node test process.
      "server-only": fileURLToPath(
        new URL("./src/test/server-only-stub.ts", import.meta.url),
      ),
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
