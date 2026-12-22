import { afterAll, beforeEach } from "vitest";
import { client } from "@/server/db";
import { closeOwnerDb, truncateAll } from "@/test/owner-db";

/**
 * Cleanup runs on the owner connection. The application role deliberately has no
 * TRUNCATE privilege, so the suite can only wipe data the same way the app could
 * — which is exactly the posture we want to keep.
 */
beforeEach(async () => {
  await truncateAll();
});

afterAll(async () => {
  await closeOwnerDb();
  await client.end();
});
