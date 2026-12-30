import { describe, expect, it } from "vitest";
import type { MembershipContext } from "@/server/auth-guard";
import { listProjects, listStatuses } from "@/server/services/projects";
import {
  createTask,
  getTaskDetail,
  listMyTasks,
  listTasks,
} from "@/server/services/tasks";
import { addMember, createUser, seedWorkspace } from "@/test/factories";

describe("who created a task", () => {
  it("is shown to every member, on the board and in the task panel", async () => {
    const owner = await createUser("Olivia Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    const [project] = await listProjects(ctx);
    const [todo] = await listStatuses(ctx, project.id);

    const created = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "Fix the login bug",
    });

    // A plain member, not the creator and not an admin.
    const maya = await createUser("Maya Member");
    const member = await addMember(ctx.workspace, maya, "member");
    const mayaCtx: MembershipContext = {
      user: { ...ctx.user, id: maya.id, name: maya.name, email: maya.email },
      workspace: ctx.workspace,
      member,
    };

    const cards = await listTasks(mayaCtx, {
      projectId: project.id,
      includeCompleted: true,
    });
    const card = cards.find((t) => t.id === created.id);
    expect(card?.creator).toEqual({
      id: owner.id,
      name: "Olivia Owner",
      image: null,
    });
    expect(card?.createdAt).toBeInstanceOf(Date);

    const detail = await getTaskDetail(mayaCtx, created.id);
    expect(detail?.creator.name).toBe("Olivia Owner");
  });

  it("is kept when the task is assigned to someone else", async () => {
    const owner = await createUser("Olivia Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    const [project] = await listProjects(ctx);
    const [todo] = await listStatuses(ctx, project.id);
    const leo = await createUser("Leo");
    const member = await addMember(ctx.workspace, leo, "member");

    await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "For Leo",
      assigneeId: leo.id,
    });

    const leoCtx: MembershipContext = {
      user: { ...ctx.user, id: leo.id, name: leo.name, email: leo.email },
      workspace: ctx.workspace,
      member,
    };
    const mine = await listMyTasks(leoCtx);
    expect(mine[0].assignee?.id).toBe(leo.id);
    expect(mine[0].creator.id).toBe(owner.id);
  });
});
