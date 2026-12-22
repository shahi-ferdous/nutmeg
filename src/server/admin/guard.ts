import "server-only";
import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getCurrentUser, type SessionUser } from "@/server/auth-guard";
import { platformAdmin, user } from "@/server/db/schema";
import { withUser } from "@/server/db/tenant";
import { isElevated } from "./elevation";

/**
 * Platform administration.
 *
 * A platform admin is a different concept from a workspace admin: it grants no
 * membership anywhere, and it exists only to operate the service. The flag
 * cannot be set through the web app — the database refuses it (see migration
 * 0010) and the only writer is the CLI, which runs as the database owner.
 */

/** The signed-in user, if they are a platform admin. Deduped per request. */
export const getPlatformAdmin = cache(async (): Promise<SessionUser | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  return (await isPlatformAdmin(user.id)) ? user : null;
});

export async function isPlatformAdmin(userId: string): Promise<boolean> {
  const rows = await withUser(userId, (tx) =>
    tx
      .select({ userId: platformAdmin.userId })
      .from(platformAdmin)
      .where(eq(platformAdmin.userId, userId))
      .limit(1),
  );
  return rows.length > 0;
}

/**
 * Gate for every admin page and action.
 *
 * A signed-in non-admin gets **404, not 403** — a 403 would confirm that the
 * panel exists.
 */
export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent("/admin")}`);
  const admin = await getPlatformAdmin();
  if (!admin) notFound();
  return admin;
}

/**
 * Platform admin *and* recently re-authenticated. Used for the panel itself and
 * for destructive actions, so a stolen session cookie is not sufficient.
 */
export async function requireElevatedAdmin(): Promise<SessionUser> {
  const admin = await requirePlatformAdmin();
  if (!(await isElevated(admin.id))) redirect("/admin/unlock");
  return admin;
}

/** True when the admin has enrolled TOTP. */
export async function hasMfaEnabled(userId: string): Promise<boolean> {
  const rows = await withUser(userId, (tx) =>
    tx
      .select({ enabled: user.twoFactorEnabled })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1),
  );
  return rows[0]?.enabled === true;
}

/**
 * Platform admins must have TOTP before the panel will open. Sending them to
 * enrolment is a redirect rather than a 404 so the requirement is actionable.
 */
export async function requireMfaEnrolled(admin: SessionUser): Promise<void> {
  if (!(await hasMfaEnabled(admin.id))) redirect("/admin/security");
}
