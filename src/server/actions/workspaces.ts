"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { runAction, ok, type ActionResult } from "@/lib/result";
import { createWorkspaceSchema, updateWorkspaceSchema } from "@/lib/validators";
import { requireMembership, requireUser } from "@/server/auth-guard";
import { withTenant } from "@/server/db/tenant";
import { workspace } from "@/server/db/schema";
import { createWorkspace } from "@/server/services/workspaces";

export async function createWorkspaceAction(input: {
  name: string;
}): Promise<ActionResult<{ slug: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const { name } = createWorkspaceSchema.parse(input);
    const created = await createWorkspace({ userId: user.id, name });
    revalidatePath("/", "layout");
    return ok({ slug: created.slug });
  });
}

export async function updateWorkspaceAction(input: {
  slug: string;
  name: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const { name } = updateWorkspaceSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");
    await withTenant(
      { workspaceId: ctx.workspace.id, userId: ctx.user.id },
      (tx) =>
        tx
          .update(workspace)
          .set({ name, updatedAt: new Date() })
          .where(eq(workspace.id, ctx.workspace.id)),
    );
    revalidatePath("/", "layout");
    return ok();
  });
}
