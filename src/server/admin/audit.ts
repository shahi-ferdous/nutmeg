import "server-only";
import { headers } from "next/headers";
import { platformAuditLog } from "@/server/db/schema";
import { withUser } from "@/server/db/tenant";

/**
 * Append-only audit of platform-admin actions.
 *
 * Writes go through `withUser` rather than `withPlatformAdmin` so that an action
 * which revokes the actor's own admin rights can still be recorded. Integrity
 * comes from the database instead: migration 0010 revoked UPDATE and DELETE on
 * this table from the application role, so history cannot be rewritten.
 */

export type AdminAction =
  | "workspace.suspend"
  | "workspace.resume"
  | "storage.self_test"
  | "storage.config_update"
  | "storage.config_clear"
  | "backup.request"
  | "backup.download"
  | "backup.delete"
  | "admin.unlock";

export async function recordAdminAction(input: {
  actorId: string;
  action: AdminAction;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  let ip: string | null = null;
  let userAgent: string | null = null;

  try {
    const requestHeaders = await headers();
    ip =
      requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      requestHeaders.get("x-real-ip");
    userAgent = requestHeaders.get("user-agent");
  } catch {
    // No request context (CLI or tests) — the action is still recorded.
  }

  await withUser(input.actorId, (tx) =>
    tx.insert(platformAuditLog).values({
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      metadata: input.metadata ?? null,
      ip,
      userAgent,
    }),
  );
}
