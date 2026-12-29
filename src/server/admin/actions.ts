"use server";

import { and, eq } from "drizzle-orm";
import { verifyPassword } from "better-auth/crypto";
import { fail, ok, runAction, type ActionResult } from "@/lib/result";
import { db } from "@/server/db";
import { account } from "@/server/db/schema";
import { rateLimit } from "@/server/rate-limit";
import { recordAdminAction } from "./audit";
import { clearElevation, issueElevation } from "./elevation";
import { requireElevatedAdmin, requirePlatformAdmin } from "./guard";
import { deleteBackup, isBackupName, requestBackup } from "./backups";
import {
  clearStorageConfig,
  saveStorageConfig,
  storageConfigInput,
  testStorageConfig,
} from "./storage-config";
import type { ProbeResult } from "@/server/storage/probe";
import {
  runStorageSelfTest,
  setWorkspaceSuspended,
  type SelfTestResult,
} from "./service";

/**
 * The only server actions the admin panel has.
 *
 * Note what is absent: nothing here can read a tenant's files, tasks or
 * projects, nothing can act as another user, and nothing can read the storage
 * credentials back (they can only be replaced). The panel is read-only over tenant data apart from suspension.
 */

/**
 * Re-authenticate to enter the panel.
 *
 * TOTP is enforced at sign-in (Better Auth), so this step proves the person at
 * the keyboard knows the password — which is what defeats a stolen session
 * cookie. Verification reads the credential account directly rather than
 * creating a second session.
 */
export async function unlockAdminAction(input: {
  password: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const admin = await requirePlatformAdmin();

    if (!rateLimit(`admin-unlock:${admin.id}`, 5, 60_000)) {
      return fail("Too many attempts. Please wait a minute and try again.");
    }

    if (!input.password || input.password.length < 1) {
      return fail("Enter your password.");
    }

    const rows = await db
      .select({ password: account.password })
      .from(account)
      .where(
        and(eq(account.userId, admin.id), eq(account.providerId, "credential")),
      )
      .limit(1);

    const hash = rows[0]?.password;
    if (!hash) {
      return fail(
        "This account signs in with a provider, so it cannot unlock the admin panel. Ask for a password to be set.",
      );
    }

    const valid = await verifyPassword({
      hash,
      password: input.password,
    });

    if (!valid) {
      return fail("That password is not correct.");
    }

    await issueElevation(admin.id);
    await recordAdminAction({
      actorId: admin.id,
      action: "admin.unlock",
      targetType: "admin_session",
      targetId: admin.id,
    });

    return ok();
  });
}

/** Drop the elevated session. */
export async function lockAdminAction(): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    await requirePlatformAdmin();
    await clearElevation();
    return ok();
  });
}

export async function suspendWorkspaceAction(input: {
  workspaceId: string;
  reason?: string | null;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();

    await setWorkspaceSuspended(admin.id, {
      workspaceId: input.workspaceId,
      suspended: true,
      reason: input.reason ?? null,
    });

    await recordAdminAction({
      actorId: admin.id,
      action: "workspace.suspend",
      targetType: "workspace",
      targetId: input.workspaceId,
      metadata: { reason: input.reason?.trim() || null },
    });

    return ok();
  });
}

export async function resumeWorkspaceAction(input: {
  workspaceId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();

    await setWorkspaceSuspended(admin.id, {
      workspaceId: input.workspaceId,
      suspended: false,
    });

    await recordAdminAction({
      actorId: admin.id,
      action: "workspace.resume",
      targetType: "workspace",
      targetId: input.workspaceId,
    });

    return ok();
  });
}

/** Exercises the configured bucket without ever revealing a credential. */
export async function storageSelfTestAction(): Promise<
  ActionResult<SelfTestResult>
> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();

    if (!rateLimit(`admin-selftest:${admin.id}`, 5, 60_000)) {
      return fail("Too many self-tests. Please wait a minute.");
    }

    const result = await runStorageSelfTest();

    await recordAdminAction({
      actorId: admin.id,
      action: "storage.self_test",
      targetType: "storage",
      metadata: { ok: result.ok, steps: result.steps.map((s) => s.step) },
    });

    return ok(result);
  });
}

/* Storage configuration ---------------------------------------------------- */

export async function testStorageConnectionAction(
  input: unknown,
): Promise<ActionResult<ProbeResult>> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();
    if (!rateLimit(`admin-storage-test:${admin.id}`, 10, 60_000)) {
      return fail("Too many tests. Please wait a minute.");
    }
    const parsed = storageConfigInput.safeParse(input);
    if (!parsed.success)
      return fail(parsed.error.issues[0]?.message ?? "Invalid input");
    return ok(await testStorageConfig(admin.id, parsed.data));
  });
}

export async function saveStorageConfigAction(
  input: unknown,
): Promise<ActionResult<ProbeResult>> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();
    if (!rateLimit(`admin-storage-save:${admin.id}`, 5, 60_000)) {
      return fail("Too many attempts. Please wait a minute.");
    }
    const parsed = storageConfigInput.safeParse(input);
    if (!parsed.success)
      return fail(parsed.error.issues[0]?.message ?? "Invalid input");
    const result = await saveStorageConfig(admin.id, parsed.data);
    if (result.ok) {
      await recordAdminAction({
        actorId: admin.id,
        action: "storage.config_update",
        targetType: "storage",
        // Never the secret.
        metadata:
          parsed.data.provider === "local"
            ? { provider: "local" }
            : {
                provider: parsed.data.provider,
                endpoint: parsed.data.endpoint,
                bucket: parsed.data.bucket,
              },
      });
    }
    return ok(result);
  });
}

export async function clearStorageConfigAction(): Promise<
  ActionResult<undefined>
> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();
    await clearStorageConfig(admin.id);
    await recordAdminAction({
      actorId: admin.id,
      action: "storage.config_clear",
      targetType: "storage",
    });
    return ok();
  });
}

/* Backups ------------------------------------------------------------------ */

export async function requestBackupAction(): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();
    if (!rateLimit(`admin-backup:${admin.id}`, 6, 60_000)) {
      return fail("Too many requests. Please wait a minute.");
    }
    await requestBackup();
    await recordAdminAction({
      actorId: admin.id,
      action: "backup.request",
      targetType: "backup",
    });
    return ok();
  });
}

export async function deleteBackupAction(input: {
  name: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const admin = await requireElevatedAdmin();
    if (!isBackupName(input.name)) return fail("Unknown backup.");
    await deleteBackup(input.name);
    await recordAdminAction({
      actorId: admin.id,
      action: "backup.delete",
      targetType: "backup",
      targetId: input.name,
    });
    return ok();
  });
}
