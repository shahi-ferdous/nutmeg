import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { generateToken, hashToken } from "@/server/crypto";
import {
  invitation,
  workspace,
  workspaceMember,
  type Invitation,
  type WorkspaceRole,
} from "@/server/db/schema";
import {
  scopeTransactionToWorkspace,
  tenantScope,
  withInvite,
  withTenant,
} from "@/server/db/tenant";
import { env } from "@/server/env";
import { isAtMemberLimit } from "@/server/storage/limits";
import type { MembershipContext } from "@/server/auth-guard";

export type CreateInvitationInput = {
  role: WorkspaceRole;
  expiresInDays: number;
  maxUses: number;
};

export type CreatedInvitation = {
  invitation: Invitation;
  token: string;
  url: string;
};

export async function createInvitation(
  ctx: MembershipContext,
  input: CreateInvitationInput,
): Promise<CreatedInvitation> {
  const token = generateToken();
  const expiresAt = new Date(
    Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000,
  );

  const [created] = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .insert(invitation)
      .values({
        workspaceId: ctx.workspace.id,
        tokenHash: hashToken(token),
        role: input.role,
        expiresAt,
        maxUses: input.maxUses,
        createdBy: ctx.user.id,
      })
      .returning(),
  );

  return {
    invitation: created,
    token,
    url: `${env.NEXT_PUBLIC_APP_URL}/invite/${token}`,
  };
}

export async function listInvitations(
  ctx: MembershipContext,
): Promise<Invitation[]> {
  return withTenant(tenantScope(ctx), (tx) =>
    tx
      .select()
      .from(invitation)
      .where(eq(invitation.workspaceId, ctx.workspace.id))
      .orderBy(desc(invitation.createdAt)),
  );
}

export async function revokeInvitation(
  ctx: MembershipContext,
  invitationId: string,
): Promise<void> {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .update(invitation)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.workspaceId, ctx.workspace.id),
        ),
      ),
  );
}

export type InvitePreview =
  | { status: "invalid" }
  | { status: "suspended"; workspaceName: string }
  | {
      status: "valid";
      workspaceName: string;
      workspaceSlug: string;
      role: WorkspaceRole;
      alreadyMember: boolean;
    };

/** Inspect an invite token without consuming it. */
export async function previewInvitation(
  userId: string,
  token: string,
): Promise<InvitePreview> {
  return withInvite(
    { userId, inviteTokenHash: hashToken(token) },
    async (tx) => {
      const rows = await tx
        .select({
          invitation,
          workspaceName: workspace.name,
          workspaceSlug: workspace.slug,
          workspaceStatus: workspace.status,
        })
        .from(invitation)
        .innerJoin(workspace, eq(workspace.id, invitation.workspaceId))
        .where(eq(invitation.tokenHash, hashToken(token)))
        .limit(1);

      const row = rows[0];
      if (!row || !isRedeemable(row.invitation)) return { status: "invalid" };

      if (row.workspaceStatus !== "active") {
        return { status: "suspended", workspaceName: row.workspaceName };
      }

      const existing = await tx
        .select({ id: workspaceMember.id })
        .from(workspaceMember)
        .where(
          and(
            eq(workspaceMember.workspaceId, row.invitation.workspaceId),
            eq(workspaceMember.userId, userId),
          ),
        )
        .limit(1);

      return {
        status: "valid",
        workspaceName: row.workspaceName,
        workspaceSlug: row.workspaceSlug,
        role: row.invitation.role,
        alreadyMember: existing.length > 0,
      };
    },
  );
}

function isRedeemable(inv: Invitation): boolean {
  return (
    inv.revokedAt === null &&
    inv.expiresAt.getTime() > Date.now() &&
    inv.uses < inv.maxUses
  );
}

export type RedeemResult =
  | { status: "invalid" }
  | { status: "workspace_full" }
  | { status: "workspace_suspended" }
  | { status: "already_member"; workspaceSlug: string }
  | { status: "joined"; workspaceSlug: string; role: WorkspaceRole };

/** Consume an invite token and add the user to the workspace. */
export async function redeemInvitation(
  userId: string,
  token: string,
): Promise<RedeemResult> {
  const tokenHash = hashToken(token);

  return withInvite({ userId, inviteTokenHash: tokenHash }, async (tx) => {
    // Lock the invite row so concurrent redemptions cannot exceed maxUses.
    const rows = await tx
      .select({
        invitation,
        workspaceSlug: workspace.slug,
        workspaceStatus: workspace.status,
      })
      .from(invitation)
      .innerJoin(workspace, eq(workspace.id, invitation.workspaceId))
      .where(eq(invitation.tokenHash, tokenHash))
      .limit(1)
      .for("update", { of: invitation });

    const row = rows[0];
    if (!row || !isRedeemable(row.invitation)) return { status: "invalid" };

    // Nobody may join a suspended workspace.
    if (row.workspaceStatus !== "active") {
      return { status: "workspace_suspended" };
    }

    const existing = await tx
      .select({ id: workspaceMember.id })
      .from(workspaceMember)
      .where(
        and(
          eq(workspaceMember.workspaceId, row.invitation.workspaceId),
          eq(workspaceMember.userId, userId),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      return { status: "already_member", workspaceSlug: row.workspaceSlug };
    }

    // Scope the transaction to the workspace the invitation grants access to,
    // otherwise the row-level policies hide the other members and the seat
    // count below would always read zero.
    await scopeTransactionToWorkspace(tx, row.invitation.workspaceId);

    // Lock the workspace row so a burst of concurrent redemptions cannot push
    // the workspace past the plan's member limit.
    await tx
      .select({ id: workspace.id })
      .from(workspace)
      .where(eq(workspace.id, row.invitation.workspaceId))
      .limit(1)
      .for("update");

    const [memberCount] = await tx
      .select({ total: sql<number>`count(*)` })
      .from(workspaceMember)
      .where(eq(workspaceMember.workspaceId, row.invitation.workspaceId));

    if (isAtMemberLimit(Number(memberCount?.total ?? 0))) {
      return { status: "workspace_full" };
    }

    await tx.insert(workspaceMember).values({
      workspaceId: row.invitation.workspaceId,
      userId,
      role: row.invitation.role,
    });

    await tx
      .update(invitation)
      .set({ uses: sql`${invitation.uses} + 1` })
      .where(eq(invitation.id, row.invitation.id));

    return {
      status: "joined",
      workspaceSlug: row.workspaceSlug,
      role: row.invitation.role,
    };
  });
}
