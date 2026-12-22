import { and, eq } from "drizzle-orm";
import type { MembershipContext } from "@/server/auth-guard";
import { db } from "@/server/db";
import {
  user,
  workspaceMember,
  type User,
  type Workspace,
  type WorkspaceMember,
} from "@/server/db/schema";
import { withUser } from "@/server/db/tenant";
import { createWorkspace } from "@/server/services/workspaces";

export async function createUser(name: string): Promise<User> {
  const id = crypto.randomUUID();
  const [created] = await db
    .insert(user)
    .values({
      id,
      name,
      email: `${id}@example.test`,
      emailVerified: true,
    })
    .returning();
  return created;
}

export type SeededWorkspace = {
  workspace: Workspace;
  member: WorkspaceMember;
  ctx: MembershipContext;
};

export async function seedWorkspace(
  owner: User,
  name: string,
): Promise<SeededWorkspace> {
  const workspace = await createWorkspace({ userId: owner.id, name });

  const [member] = await withUser(owner.id, (tx) =>
    tx
      .select()
      .from(workspaceMember)
      .where(
        and(
          eq(workspaceMember.workspaceId, workspace.id),
          eq(workspaceMember.userId, owner.id),
        ),
      )
      .limit(1),
  );

  return {
    workspace,
    member,
    ctx: {
      user: {
        id: owner.id,
        name: owner.name,
        email: owner.email,
        image: owner.image,
      },
      workspace,
      member,
    },
  };
}

export async function addMember(
  workspace: Workspace,
  memberUser: User,
  role: "admin" | "member",
): Promise<WorkspaceMember> {
  const [created] = await withUser(memberUser.id, async (tx) => {
    // The workspace_member policy allows inserting your own row.
    return tx
      .insert(workspaceMember)
      .values({ workspaceId: workspace.id, userId: memberUser.id, role })
      .returning();
  });
  return created;
}
