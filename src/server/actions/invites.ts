"use server";

import { revalidatePath } from "next/cache";
import { ok, fail, runAction, type ActionResult } from "@/lib/result";
import { createInviteSchema, inviteTokenSchema } from "@/lib/validators";
import { requireMembership, requireUser } from "@/server/auth-guard";
import { rateLimit } from "@/server/rate-limit";
import { listMembers } from "@/server/services/members";
import { MAX_MEMBERS_PER_WORKSPACE, isAtMemberLimit } from "@/server/storage/limits";
import {
  createInvitation,
  redeemInvitation,
  revokeInvitation,
} from "@/server/services/invites";

export async function createInviteAction(input: {
  slug: string;
  role: "admin" | "member";
  expiresInDays: number;
  maxUses: number;
}): Promise<ActionResult<{ id: string; url: string }>> {
  return runAction(async () => {
    const parsed = createInviteSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");

    const members = await listMembers(ctx);
    if (isAtMemberLimit(members.length)) {
      return fail(
        `This workspace is at its ${MAX_MEMBERS_PER_WORKSPACE}-member limit.`,
      );
    }

    const created = await createInvitation(ctx, parsed);
    revalidatePath(`/w/${input.slug}/settings/members`);
    return ok({ id: created.invitation.id, url: created.url });
  });
}

export async function revokeInviteAction(input: {
  slug: string;
  invitationId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    await revokeInvitation(ctx, input.invitationId);
    revalidatePath(`/w/${input.slug}/settings/members`);
    return ok();
  });
}

export async function redeemInvitationAction(input: {
  token: string;
}): Promise<ActionResult<{ workspaceSlug: string }>> {
  return runAction(async () => {
    const user = await requireUser();

    if (!rateLimit(`invite-redeem:${user.id}`, 10, 60_000)) {
      return fail("Too many attempts. Please wait a moment and try again.");
    }

    const token = inviteTokenSchema.parse(input.token);
    const result = await redeemInvitation(user.id, token);

    if (result.status === "invalid") {
      return fail("This invitation is invalid, expired or already used.");
    }

    if (result.status === "workspace_full") {
      return fail(
        `This workspace has reached its ${MAX_MEMBERS_PER_WORKSPACE}-member limit.`,
      );
    }

    if (result.status === "workspace_suspended") {
      return fail(
        "That workspace is currently suspended, so it is not accepting new members.",
      );
    }

    revalidatePath("/", "layout");
    return ok({ workspaceSlug: result.workspaceSlug });
  });
}
