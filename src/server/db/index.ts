import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/server/env";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  nutmegPgClient?: ReturnType<typeof postgres>;
};

/**
 * `prepare: false` keeps us compatible with transaction-mode connection
 * poolers (PgBouncer) which do not support named prepared statements.
 */
export const client =
  globalForDb.nutmegPgClient ??
  postgres(env.DATABASE_URL, {
    max: env.NODE_ENV === "production" ? 20 : 5,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
  });

if (env.NODE_ENV !== "production") {
  globalForDb.nutmegPgClient = client;
}

export const db = drizzle(client, { schema });

export type DbClient = typeof db;
export type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

/** An executor that is either the root client or an open transaction. */
export type Executor = DbClient | Transaction;

export { schema };
