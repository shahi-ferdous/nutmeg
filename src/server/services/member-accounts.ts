import "server-only";
import { eq, sql } from "drizzle-orm";
import { randomInt } from "node:crypto";
import { auth } from "@/server/auth";
import type { MembershipContext } from "@/server/auth-guard";
import { db } from "@/server/db";
import { user, workspaceMember, type WorkspaceRole } from "@/server/db/schema";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { isAtMemberLimit } from "@/server/storage/limits";

/** No 0/O, 1/l/I: the password gets read aloud or retyped from a chat. */
const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generatePassword(length = 16): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export type MemberAccountResult =
  | { status: "created"; userId: string; email: string; password: string }
  | { status: "email_taken" }
  | { status: "workspace_full" };

/**
 * Create an account for someone and add them to the workspace in one step, for
 * admins who would rather hand over a password than a link.
 *
 * An address that already has an account is refused rather than touched: an
 * admin must never be able to set another person's password.
 */
export async function createMemberAccount(
  ctx: MembershipContext,
  input: { name: string; email: string; role: WorkspaceRole },
): Promise<MemberAccountResult> {
  const email = input.email.trim().toLowerCase();

  const [{ total }] = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({ total: sql<number>`count(*)` })
      .from(workspaceMember)
      .where(eq(workspaceMember.workspaceId, ctx.workspace.id)),
  );
  if (isAtMemberLimit(Number(total))) return { status: "workspace_full" };

  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = ${email}`)
    .limit(1);
  if (existing.length > 0) return { status: "email_taken" };

  const password = generatePassword();
  const authCtx = await auth.$context;
  const hash = await authCtx.password.hash(password);

  let userId: string;
  try {
    const created = await authCtx.internalAdapter.createUser(
      { name: input.name.trim(), email, emailVerified: false },
      { method: "admin-created" },
    );
    userId = created.id;
    await authCtx.internalAdapter.linkAccount({
      userId,
      providerId: "credential",
      accountId: userId,
      password: hash,
    });
  } catch {
    // Two admins adding the same address at once.
    return { status: "email_taken" };
  }

  try {
    await withTenant(tenantScope(ctx), (tx) =>
      tx.insert(workspaceMember).values({
        workspaceId: ctx.workspace.id,
        userId,
        role: input.role,
      }),
    );
  } catch (error) {
    // Don't leave an account that belongs to nobody.
    await db.delete(user).where(eq(user.id, userId));
    throw error;
  }

  return { status: "created", userId, email, password };
}
