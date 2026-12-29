import "server-only";
import { eq, sql } from "drizzle-orm";
import type { MembershipContext } from "@/server/auth-guard";
import { db, type Transaction } from "./index";
import { platformAdmin } from "./schema";

/**
 * Tenant-scoped database access.
 *
 * Every tenant table carries `workspace_id` and is protected by Postgres
 * row-level security keyed on the `app.*` settings below. Those settings are
 * transaction-local (`set_config(..., true)`), so they are set for exactly one
 * transaction and never leak across pooled connections.
 *
 * If a query against a tenant table runs *outside* these helpers the settings
 * are unset, RLS matches no rows, and the query fails closed — returning
 * nothing rather than another tenant's data.
 */

export type TenantContext = {
  workspaceId: string;
  userId: string;
};

/** Narrow a resolved membership down to the ids RLS needs. */
export function tenantScope(ctx: MembershipContext): TenantContext {
  return { workspaceId: ctx.workspace.id, userId: ctx.user.id };
}

export type IdentityContext = {
  userId: string;
};

export type InviteContext = {
  userId: string;
  inviteTokenHash: string;
};

const SETTING_KEYS = {
  userId: "app.user_id",
  workspaceId: "app.workspace_id",
  inviteTokenHash: "app.invite_token_hash",
  apiTokenHash: "app.api_token_hash",
} as const;

type Settings = {
  userId?: string;
  workspaceId?: string;
  inviteTokenHash?: string;
  apiTokenHash?: string;
};

async function withSettings<T>(
  settings: Settings,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    for (const [field, key] of Object.entries(SETTING_KEYS)) {
      const value = settings[field as keyof Settings];
      if (value !== undefined) {
        await tx.execute(sql`select set_config(${key}, ${value}, true)`);
      }
    }
    return fn(tx);
  });
}

/**
 * Run `fn` with only the acting user set. Use for operations that are not yet
 * scoped to a single workspace (listing the workspaces a user belongs to,
 * creating a workspace).
 */
export function withUser<T>(
  userId: string,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return withSettings({ userId }, fn);
}

/**
 * Run `fn` scoped to a single workspace and user. This is the default way to
 * touch tenant data.
 */
export function withTenant<T>(
  ctx: TenantContext,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return withSettings({ userId: ctx.userId, workspaceId: ctx.workspaceId }, fn);
}

/**
 * Run `fn` with the acting user and the hash of an invite token being redeemed.
 * Only the invitation row matching that exact token hash becomes visible.
 */
export function withInvite<T>(
  ctx: InviteContext,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return withSettings(
    { userId: ctx.userId, inviteTokenHash: ctx.inviteTokenHash },
    fn,
  );
}

/**
 * Run `fn` with only the hash of an API token being authenticated. Only the
 * `api_token` row matching that exact hash becomes visible.
 */
export function withApiTokenHash<T>(
  apiTokenHash: string,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return withSettings({ apiTokenHash }, fn);
}

/**
 * Widen an in-flight transaction to a workspace's scope.
 *
 * Used by invite redemption: the invitation itself is the authorisation to act
 * on that workspace, and without this the row-level policies would hide every
 * existing member — which would make a member-count limit silently ineffective.
 */
export async function scopeTransactionToWorkspace(
  tx: Transaction,
  workspaceId: string,
): Promise<void> {
  await tx.execute(
    sql`select set_config('app.workspace_id', ${workspaceId}, true)`,
  );
}

/**
 * Cross-tenant access for the platform admin panel — the ONLY way to set
 * `app.platform_admin`.
 *
 * Deliberately not routed through `withSettings`: verifying the caller and
 * raising the flag must be inseparable, so there is no way to ask for the flag
 * without proving the user first.
 *
 * The database enforces the same thing independently — `app_is_platform_admin()`
 * also requires a matching row in `platform_admin` — and the app role cannot
 * INSERT into that table at all.
 */
export async function withPlatformAdmin<T>(
  adminUserId: string,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.user_id', ${adminUserId}, true)`,
    );

    const rows = await tx
      .select({ userId: platformAdmin.userId })
      .from(platformAdmin)
      .where(eq(platformAdmin.userId, adminUserId))
      .limit(1);

    if (rows.length === 0) {
      throw new Error("withPlatformAdmin called for a non-admin user");
    }

    await tx.execute(sql`select set_config('app.platform_admin', 'on', true)`);

    return fn(tx);
  });
}
