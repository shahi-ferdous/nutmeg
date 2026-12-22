/**
 * Platform admin management.
 *
 *   pnpm admin:grant <email> [note]
 *   pnpm admin:revoke <email>
 *   pnpm admin:list
 *
 * Runs on the owner connection, outside the web process. This is deliberate:
 * migration 0010 removed INSERT/UPDATE/DELETE on `platform_admin` from the
 * application role, so the web app cannot create a platform admin even if a bug
 * or an attacker wanted it to. There is no HTTP endpoint for any of this.
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { platformAdmin, user } from "../src/server/db/schema";

const [command, email, ...rest] = process.argv.slice(2);

const connectionString =
  process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  console.error("DATABASE_ADMIN_URL (or DATABASE_URL) must be set");
  process.exit(1);
}

const client = postgres(connectionString, { max: 1, prepare: false });
const db = drizzle(client);

async function findUser(emailAddress: string) {
  const [found] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.email, emailAddress))
    .limit(1);
  return found ?? null;
}

async function main() {
  if (!command) {
    console.error("Usage: admin <grant|revoke|list> [email] [note]");
    process.exit(1);
  }

  if (command === "list") {
    const rows = await db
      .select({
        userId: platformAdmin.userId,
        email: user.email,
        name: user.name,
        note: platformAdmin.note,
        createdAt: platformAdmin.createdAt,
      })
      .from(platformAdmin)
      .innerJoin(user, eq(user.id, platformAdmin.userId))
      .orderBy(platformAdmin.createdAt);

    if (rows.length === 0) {
      console.log(
        "No platform admins. Grant one with: pnpm admin:grant <email>",
      );
      return;
    }
    console.log(`${rows.length} platform admin(s):`);
    for (const row of rows) {
      console.log(
        `  ${row.email}  (${row.name})  since ${row.createdAt.toISOString()}${
          row.note ? `  — ${row.note}` : ""
        }`,
      );
    }
    return;
  }

  if (!email) {
    console.error(`Usage: admin ${command} <email>`);
    process.exit(1);
  }

  const account = await findUser(email);
  if (!account) {
    console.error(
      `No user with email ${email}. They must sign up in the app first.`,
    );
    process.exit(1);
  }

  if (command === "grant") {
    const note = rest.join(" ").trim() || null;
    await db
      .insert(platformAdmin)
      .values({ userId: account.id, note })
      .onConflictDoNothing();
    console.log(`Granted platform admin to ${email}`);
    console.log("They must enrol TOTP before the panel will open.");
    return;
  }

  if (command === "revoke") {
    const removed = await db
      .delete(platformAdmin)
      .where(eq(platformAdmin.userId, account.id))
      .returning({ userId: platformAdmin.userId });

    console.log(
      removed.length > 0
        ? `Revoked platform admin from ${email}`
        : `${email} was not a platform admin`,
    );
    return;
  }

  console.error(`Unknown command: ${command}`);
  process.exit(1);
}

main()
  .catch(async (error) => {
    console.error(error);
    await client.end();
    process.exit(1);
  })
  .finally(async () => {
    await client.end();
  });
