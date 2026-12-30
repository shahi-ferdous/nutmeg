import "server-only";
import { asc, eq } from "drizzle-orm";
import type { MembershipContext } from "@/server/auth-guard";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { user, workspaceMember, type WorkspaceRole } from "@/server/db/schema";

export type MemberSummary = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  avatarColor: number | null;
  role: WorkspaceRole;
  joinedAt: Date;
};

export async function listMembers(
  ctx: MembershipContext,
): Promise<MemberSummary[]> {
  const rows = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        avatarColor: user.avatarColor,
        role: workspaceMember.role,
        joinedAt: workspaceMember.createdAt,
      })
      .from(workspaceMember)
      .innerJoin(user, eq(user.id, workspaceMember.userId))
      .where(eq(workspaceMember.workspaceId, ctx.workspace.id))
      .orderBy(asc(workspaceMember.createdAt)),
  );

  return rows;
}
