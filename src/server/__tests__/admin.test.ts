import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Drizzle wraps driver errors, so the Postgres message lives on `cause`.
 * Returns the innermost message of a failed call, or "" if it did not throw.
 */
async function failureMessage(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "";
  } catch (error) {
    let current: unknown = error;
    let message = "";
    for (let depth = 0; depth < 5 && current; depth++) {
      if (current instanceof Error) message = current.message;
      current = (current as { cause?: unknown }).cause;
    }
    return message;
  }
}
import type { MembershipContext } from "@/server/auth-guard";
import { db } from "@/server/db";
import {
  attachment as attachmentTable,
  platformAdmin,
  platformAuditLog,
  project,
  status,
  task as taskTable,
  user,
  workspace,
  workspaceMember,
} from "@/server/db/schema";
import { withPlatformAdmin, withUser } from "@/server/db/tenant";
import { recordAdminAction } from "@/server/admin/audit";
import {
  getPlatformTotals,
  getStorageHealth,
  getWorkspaceDetail,
  listRecentActions,
  listWorkspaces,
  runStorageSelfTest,
  setWorkspaceSuspended,
} from "@/server/admin/service";
import { hasMfaEnabled, isPlatformAdmin } from "@/server/admin/guard";
import { listProjects, listStatuses } from "@/server/services/projects";
import {
  getAttachmentForRead,
  createUploadTicket,
  confirmUpload,
  createDownloadUrl,
} from "@/server/services/storage";
import {
  createInvitation,
  previewInvitation,
  redeemInvitation,
} from "@/server/services/invites";
import { createTask } from "@/server/services/tasks";
import { createUser, seedWorkspace } from "@/test/factories";
import { grantPlatformAdmin } from "@/test/owner-db";
import { putDirect, resetS3Mock, store } from "@/test/s3-mock";
import { pngBytes } from "@/test/images";

vi.mock(
  "@aws-sdk/client-s3",
  async () => (await import("@/test/s3-mock")).s3Module,
);
vi.mock(
  "@aws-sdk/s3-request-presigner",
  async () => (await import("@/test/s3-mock")).presignerModule,
);

async function setup() {
  const owner = await createUser("Owner");
  const member = await createUser("Member");
  const seeded = await seedWorkspace(owner, `Admin ${crypto.randomUUID()}`);

  await withUser(member.id, (tx) =>
    tx.insert(workspaceMember).values({
      workspaceId: seeded.workspace.id,
      userId: member.id,
      role: "member",
    }),
  );

  const [firstProject] = await listProjects(seeded.ctx);
  const [firstStatus] = await listStatuses(seeded.ctx, firstProject.id);

  await createTask(seeded.ctx, {
    projectId: firstProject.id,
    statusId: firstStatus.id,
    title: "A task that the operator must not be able to read",
  });

  return { owner, memberUser: member, ...seeded };
}

/** Re-read the workspace so a context reflects a status change made after it. */
async function refreshCtx(ctx: MembershipContext): Promise<MembershipContext> {
  const [fresh] = await withUser(ctx.user.id, (tx) =>
    tx
      .select()
      .from(workspace)
      .where(eq(workspace.id, ctx.workspace.id))
      .limit(1),
  );
  return { ...ctx, workspace: fresh };
}

beforeEach(() => {
  resetS3Mock();
});

describe("platform admin identity", () => {
  it("is not the same thing as a workspace admin", async () => {
    const { owner } = await setup();

    // The owner is an admin of their workspace.
    expect(owner.id).toBeTruthy();
    // …but not a platform admin.
    expect(await isPlatformAdmin(owner.id)).toBe(false);
  });

  it("refuses to raise the cross-tenant flag for a non-admin", async () => {
    const { owner } = await setup();
    await expect(withPlatformAdmin(owner.id, async () => true)).rejects.toThrow(
      /non-admin/i,
    );
  });

  it("works once granted, and the grant is owner-only", async () => {
    const { owner } = await setup();
    await grantPlatformAdmin(owner.id);

    expect(await isPlatformAdmin(owner.id)).toBe(true);
    const totals = await withPlatformAdmin(owner.id, async () => "ok");
    expect(totals).toBe("ok");
  });

  it("cannot be inserted by the application role", async () => {
    const { owner } = await setup();

    // The web app runs as `nutmeg_app`, which has no INSERT on this table, so
    // privilege escalation through the app is impossible rather than merely
    // unimplemented.
    const message = await failureMessage(() =>
      db.insert(platformAdmin).values({ userId: owner.id }),
    );
    expect(message).toMatch(/permission denied/i);
  });
});

describe("the cross-tenant bypass is narrow", () => {
  it("reaches workspace metadata but not tenant content", async () => {
    const { owner } = await setup();
    await grantPlatformAdmin(owner.id);

    const counts = await withPlatformAdmin(owner.id, async (tx) => ({
      workspaces: (await tx.select().from(workspace)).length,
      members: (await tx.select().from(workspaceMember)).length,
      projects: (await tx.select().from(project)).length,
      statuses: (await tx.select().from(status)).length,
      tasks: (await tx.select().from(taskTable)).length,
      attachments: (await tx.select().from(attachmentTable)).length,
    }));

    // The panel's purpose.
    expect(counts.workspaces).toBe(1);
    expect(counts.members).toBe(2);

    // Deliberately unreachable: no policy grants the bypass to these tables, so
    // the panel can never read a tenant's files or work items.
    expect(counts.projects).toBe(0);
    expect(counts.statuses).toBe(0);
    expect(counts.tasks).toBe(0);
    expect(counts.attachments).toBe(0);
  });

  it("fails closed without the flag", async () => {
    const { owner, memberUser } = await setup();

    // A plain user-scoped transaction sees only what belongs to them.
    const visible = await withUser(memberUser.id, (tx) =>
      tx.select().from(workspace),
    );
    expect(visible).toHaveLength(1);

    const allMembers = await withUser(memberUser.id, (tx) =>
      tx.select().from(workspaceMember),
    );
    // Their own membership only — not the other member, not other workspaces.
    expect(allMembers).toHaveLength(1);
    expect(allMembers[0].userId).toBe(memberUser.id);
    expect(owner.id).toBeTruthy();
  });

  it("reports platform totals and workspace detail", async () => {
    const { owner } = await setup();
    await grantPlatformAdmin(owner.id);

    const totals = await getPlatformTotals(owner.id);
    expect(totals.workspaces).toBe(1);
    expect(totals.members).toBe(2);
    expect(totals.suspended).toBe(0);

    const listed = await listWorkspaces(owner.id, { sort: "usage" });
    expect(listed.total).toBe(1);
    expect(listed.rows[0].ownerEmail).toContain("@example.test");
    expect(listed.rows[0].memberCount).toBe(2);

    const detail = await getWorkspaceDetail(owner.id, listed.rows[0].id);
    expect(detail?.members).toHaveLength(2);
    expect(detail?.members.some((m) => m.isOwner)).toBe(true);
    expect(detail?.members.map((m) => m.email).every(Boolean)).toBe(true);
  });
});

describe("suspend and resume", () => {
  it("locks the workspace out of reads, writes and invites, then restores it", async () => {
    const { owner, memberUser, workspace: ws, ctx } = await setup();
    await grantPlatformAdmin(owner.id);

    // A ready attachment, so we can prove reads are blocked too.
    const bytes = pngBytes(256);
    const ticket = await createUploadTicket(ctx, {
      filename: "photo.png",
      contentType: "image/png",
      size: bytes.byteLength,
    });
    putDirect(ticket.key, bytes, "image/png");
    await confirmUpload(ctx, { attachmentId: ticket.attachmentId });

    // Act as the ordinary member from here on.
    const memberCtx = {
      ...ctx,
      user: { ...ctx.user, id: memberUser.id },
    } as MembershipContext;
    const activeMemberCtx = await refreshCtx(memberCtx);

    // Before suspension the file reads fine.
    expect(
      await getAttachmentForRead(activeMemberCtx, ticket.attachmentId),
    ).not.toBeNull();

    const invite = await createInvitation(ctx, {
      role: "member",
      expiresInDays: 7,
      maxUses: 5,
    });

    // ── suspend ──────────────────────────────────────────────────────────────
    await setWorkspaceSuspended(owner.id, {
      workspaceId: ws.id,
      suspended: true,
      reason: "Payment overdue",
    });
    await recordAdminAction({
      actorId: owner.id,
      action: "workspace.suspend",
      targetType: "workspace",
      targetId: ws.id,
      metadata: { reason: "Payment overdue" },
    });

    const suspended = await refreshCtx(activeMemberCtx);
    expect(suspended.workspace.status).toBe("suspended");
    expect(suspended.workspace.suspendedBy).toBe(owner.id);
    expect(suspended.workspace.suspendedAt).not.toBeNull();
    expect(suspended.workspace.suspendedReason).toBe("Payment overdue");

    // Reads are blocked.
    expect(
      await getAttachmentForRead(suspended, ticket.attachmentId),
    ).toBeNull();
    expect(await createDownloadUrl(suspended, ticket.attachmentId)).toBeNull();

    // Joining is blocked.
    const joiner = await createUser("Joiner");
    expect((await redeemInvitation(joiner.id, invite.token)).status).toBe(
      "workspace_suspended",
    );
    expect((await previewInvitation(joiner.id, invite.token)).status).toBe(
      "suspended",
    );

    // Writes are blocked: the quota reservation never happens either.
    await expect(
      createUploadTicket(suspended, {
        filename: "new.png",
        contentType: "image/png",
        size: 128,
      }),
    ).rejects.toBeTruthy();

    // ── resume ───────────────────────────────────────────────────────────────
    await setWorkspaceSuspended(owner.id, {
      workspaceId: ws.id,
      suspended: false,
    });

    const resumed = await refreshCtx(activeMemberCtx);
    expect(resumed.workspace.status).toBe("active");
    expect(resumed.workspace.suspendedReason).toBeNull();
    expect(
      await getAttachmentForRead(resumed, ticket.attachmentId),
    ).not.toBeNull();
    expect((await redeemInvitation(joiner.id, invite.token)).status).toBe(
      "joined",
    );
  });

  it("does not touch other workspaces", async () => {
    const { owner, workspace: ws } = await setup();
    const other = await seedWorkspace(owner, `Other ${crypto.randomUUID()}`);
    await grantPlatformAdmin(owner.id);

    await setWorkspaceSuspended(owner.id, {
      workspaceId: ws.id,
      suspended: true,
      reason: "test",
    });

    const [untouched] = await withUser(owner.id, (tx) =>
      tx
        .select({ status: workspace.status })
        .from(workspace)
        .where(eq(workspace.id, other.workspace.id))
        .limit(1),
    );
    expect(untouched.status).toBe("active");
  });
});

describe("audit log", () => {
  it("records actions and is append-only for the application role", async () => {
    const { owner } = await setup();
    await grantPlatformAdmin(owner.id);

    await recordAdminAction({
      actorId: owner.id,
      action: "workspace.suspend",
      targetType: "workspace",
      targetId: owner.id,
      metadata: { reason: "because" },
    });

    const actions = await listRecentActions(owner.id);
    expect(actions).toHaveLength(1);
    expect(actions[0].action).toBe("workspace.suspend");
    expect(actions[0].actorEmail).toContain("@example.test");

    // Migration 0010 revoked UPDATE and DELETE, so history cannot be rewritten
    // even by application-level code.
    expect(
      await failureMessage(() =>
        db.update(platformAuditLog).set({ action: "tampered" }),
      ),
    ).toMatch(/permission denied/i);
    expect(await failureMessage(() => db.delete(platformAuditLog))).toMatch(
      /permission denied/i,
    );
  });
});

describe("storage health", () => {
  it("never exposes a credential", async () => {
    const { owner } = await setup();
    await grantPlatformAdmin(owner.id);

    const health = await getStorageHealth(owner.id);
    const serialised = JSON.stringify(health);
    expect(serialised).not.toMatch(/secret/i);
    expect(serialised).not.toContain("test-secret");
    expect(serialised).not.toContain("test-key-id");
    expect(health.bucket).toBe("test-bucket");
  });

  it("self-test exercises the bucket and cleans up after itself", async () => {
    const { owner } = await setup();
    await grantPlatformAdmin(owner.id);

    const result = await runStorageSelfTest();
    expect(result.ok).toBe(true);
    expect(result.steps.map((step) => step.step)).toEqual([
      "write",
      "stat",
      "read",
      "delete",
    ]);
    // The throwaway object is removed from the bucket again.
    expect(
      [...store.keys()].filter((key) => key.startsWith("_healthcheck/")),
    ).toHaveLength(0);
  });
});

describe("MFA", () => {
  it("is not enabled by default, which keeps the panel closed", async () => {
    const { owner } = await setup();
    await grantPlatformAdmin(owner.id);
    expect(await hasMfaEnabled(owner.id)).toBe(false);
  });

  it("reads the flag once set", async () => {
    const { owner } = await setup();
    await withUser(owner.id, (tx) =>
      tx
        .update(user)
        .set({ twoFactorEnabled: true })
        .where(eq(user.id, owner.id)),
    );
    expect(await hasMfaEnabled(owner.id)).toBe(true);
  });
});
