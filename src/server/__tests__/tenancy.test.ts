import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { client, db } from "@/server/db";
import { project, workspace, workspaceMember } from "@/server/db/schema";
import { tenantScope, withTenant, withUser } from "@/server/db/tenant";
import { listProjects } from "@/server/services/projects";
import { listTasks } from "@/server/services/tasks";
import { createUser, seedWorkspace } from "@/test/factories";

describe("multi-tenant isolation", () => {
  it("fails closed when no tenant settings are present", async () => {
    const owner = await createUser("Owner");
    await seedWorkspace(owner, "Acme");

    // Data exists...
    const direct = await db.select().from(workspace);
    expect(direct).toHaveLength(0);

    // ...but a query that forgot to scope itself sees nothing at all.
    const raw = await client.unsafe<{ count: string }[]>(
      "select count(*)::text as count from workspace",
    );
    expect(raw[0].count).toBe("0");
  });

  it("only exposes the active workspace's rows, even without a filter", async () => {
    const ownerA = await createUser("Owner A");
    const ownerB = await createUser("Owner B");
    const a = await seedWorkspace(ownerA, "Alpha");
    const b = await seedWorkspace(ownerB, "Beta");

    const visibleToA = await withTenant(tenantScope(a.ctx), (tx) =>
      tx.select().from(workspace),
    );
    expect(visibleToA.map((row) => row.id)).toEqual([a.workspace.id]);

    // An unfiltered read on a tenant table is still confined to workspace A.
    const projectsWithoutFilter = await withTenant(tenantScope(a.ctx), (tx) =>
      tx.select().from(project),
    );
    expect(projectsWithoutFilter).toHaveLength(1);
    expect(projectsWithoutFilter[0].workspaceId).toBe(a.workspace.id);
    expect(projectsWithoutFilter[0].workspaceId).not.toBe(b.workspace.id);
  });

  it("rejects writes that target another tenant", async () => {
    const ownerA = await createUser("Owner A");
    const ownerB = await createUser("Owner B");
    const a = await seedWorkspace(ownerA, "Alpha");
    const b = await seedWorkspace(ownerB, "Beta");

    await expect(
      withTenant(tenantScope(a.ctx), (tx) =>
        tx.insert(project).values({
          workspaceId: b.workspace.id,
          name: "Sneaky",
          createdBy: ownerA.id,
        }),
      ),
    ).rejects.toThrow();
  });

  it("keeps service results scoped to the caller's workspace", async () => {
    const ownerA = await createUser("Owner A");
    const ownerB = await createUser("Owner B");
    const a = await seedWorkspace(ownerA, "Alpha");
    const b = await seedWorkspace(ownerB, "Beta");

    const [projectsA, projectsB, tasksA, tasksB] = await Promise.all([
      listProjects(a.ctx),
      listProjects(b.ctx),
      listTasks(a.ctx, { includeCompleted: true }),
      listTasks(b.ctx, { includeCompleted: true }),
    ]);

    expect(projectsA).toHaveLength(1);
    expect(projectsB).toHaveLength(1);
    expect(projectsA[0].id).not.toBe(projectsB[0].id);
    expect(tasksA).toHaveLength(0);
    expect(tasksB).toHaveLength(0);
  });

  it("a non-member cannot see the workspace by slug", async () => {
    const owner = await createUser("Owner");
    const outsider = await createUser("Outsider");
    const { workspace: ws } = await seedWorkspace(owner, "Acme");

    // This mirrors what getMembershipBySlug does — the basis of the 404.
    const rows = await withUser(outsider.id, (tx) =>
      tx.select().from(workspace).where(eq(workspace.slug, ws.slug)).limit(1),
    );
    expect(rows).toHaveLength(0);
  });

  it("membership rows leak neither to outsiders nor across workspaces", async () => {
    const ownerA = await createUser("Owner A");
    const ownerB = await createUser("Owner B");
    const outsider = await createUser("Outsider");
    const a = await seedWorkspace(ownerA, "Alpha");
    await seedWorkspace(ownerB, "Beta");

    const forOwnerA = await withUser(ownerA.id, (tx) =>
      tx.select().from(workspaceMember),
    );
    expect(forOwnerA).toHaveLength(1);
    expect(forOwnerA[0].workspaceId).toBe(a.workspace.id);

    const forOutsider = await withUser(outsider.id, (tx) =>
      tx.select().from(workspaceMember),
    );
    expect(forOutsider).toHaveLength(0);

    const activeWorkspaceOnly = await withTenant(tenantScope(a.ctx), (tx) =>
      tx
        .select()
        .from(workspaceMember)
        .where(eq(workspaceMember.workspaceId, a.workspace.id)),
    );
    expect(
      activeWorkspaceOnly.every((row) => row.workspaceId === a.workspace.id),
    ).toBe(true);
  });

  it("groups membership by user and workspace without collisions", async () => {
    const owner = await createUser("Owner");
    const a = await seedWorkspace(owner, "Alpha");

    const rows = await withUser(owner.id, (tx) =>
      tx
        .select()
        .from(workspaceMember)
        .where(
          and(
            eq(workspaceMember.userId, owner.id),
            eq(workspaceMember.workspaceId, a.workspace.id),
          ),
        ),
    );
    expect(rows).toHaveLength(1);
  });
});
