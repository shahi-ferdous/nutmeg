"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { fail, ok, runAction, type ActionResult } from "@/lib/result";
import {
  addMemberAccountSchema,
  removeMemberSchema,
  updateMemberRoleSchema,
} from "@/lib/validators";
import { requireMembership } from "@/server/auth-guard";
import { withTenant } from "@/server/db/tenant";
import { workspaceMember } from "@/server/db/schema";
import { env } from "@/server/env";
import { rateLimit } from "@/server/rate-limit";
import { createMemberAccount } from "@/server/services/member-accounts";
import { MAX_MEMBERS_PER_WORKSPACE } from "@/server/storage/limits";

export async function updateMemberRoleAction(input: {
  slug: string;
  userId: string;
  role: "admin" | "member";
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const { userId, role } = updateMemberRoleSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");

    if (userId === ctx.workspace.ownerId && role !== "admin") {
      return fail("The workspace owner must remain an admin.");
    }

    await withTenant(
      { workspaceId: ctx.workspace.id, userId: ctx.user.id },
      (tx) =>
        tx
          .update(workspaceMember)
          .set({ role })
          .where(
            and(
              eq(workspaceMember.workspaceId, ctx.workspace.id),
              eq(workspaceMember.userId, userId),
            ),
          ),
    );

    revalidatePath(`/w/${input.slug}/settings/members`);
    return ok();
  });
}

export async function removeMemberAction(input: {
  slug: string;
  userId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const { userId } = removeMemberSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");

    if (userId === ctx.workspace.ownerId) {
      return fail("The workspace owner cannot be removed.");
    }
    if (userId === ctx.user.id) {
      return fail("You cannot remove yourself from the workspace.");
    }

    await withTenant(
      { workspaceId: ctx.workspace.id, userId: ctx.user.id },
      async (tx) => {
        // Reassign the departing member's tasks so nothing is orphaned onto a
        // user who can no longer see them.
        await tx.execute(sql`
          update task
          set assignee_id = null, updated_at = now()
          where workspace_id = ${ctx.workspace.id} and assignee_id = ${userId}
        `);
        await tx
          .delete(workspaceMember)
          .where(
            and(
              eq(workspaceMember.workspaceId, ctx.workspace.id),
              eq(workspaceMember.userId, userId),
            ),
          );
      },
    );

    revalidatePath(`/w/${input.slug}/settings/members`);
    return ok();
  });
}

export async function addMemberWithPasswordAction(input: {
  slug: string;
  name: string;
  email: string;
  role: "admin" | "member";
}): Promise<
  ActionResult<{ email: string; password: string; signInUrl: string }>
> {
  return runAction(async () => {
    const parsed = addMemberAccountSchema.parse({
      name: input.name,
      email: input.email,
      role: input.role,
    });
    const ctx = await requireMembership(input.slug, "admin");

    if (!rateLimit(`add-member:${ctx.user.id}`, 20, 60 * 60_000)) {
      return fail("Too many accounts created. Please try again later.");
    }

    const result = await createMemberAccount(ctx, parsed);
    if (result.status === "workspace_full") {
      return fail(
        `This workspace is at its ${MAX_MEMBERS_PER_WORKSPACE}-member limit.`,
      );
    }
    if (result.status === "email_taken") {
      return fail(
        "That email already has a Nutmeg account. Send them an invite link instead.",
      );
    }

    revalidatePath(`/w/${input.slug}/settings/members`);
    return ok({
      email: result.email,
      password: result.password,
      signInUrl: `${env.NEXT_PUBLIC_APP_URL}/sign-in`,
    });
  });
}
