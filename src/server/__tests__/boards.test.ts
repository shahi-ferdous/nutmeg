import { describe, expect, it } from "vitest";
import {
  createProject,
  deleteProject,
  listProjects,
  listStatuses,
} from "@/server/services/projects";
import {
  createBoard,
  deleteBoard,
  countBoardTasks,
  listBoards,
  listWorkspaceBoards,
  renameBoard,
} from "@/server/services/boards";
import {
  createTask,
  createTasks,
  deleteTask,
  deleteTasks,
  listTasks,
  moveTasksToBoard,
  updateTask,
} from "@/server/services/tasks";
import { addMember, createUser, seedWorkspace } from "@/test/factories";
import { UserError } from "@/server/errors";

async function setup() {
  const owner = await createUser("Olivia Owner");
  const seeded = await seedWorkspace(owner, "Acme");
  const [project] = await listProjects(seeded.ctx);
  const statuses = await listStatuses(seeded.ctx, project.id);
  return { ...seeded, project, statuses };
}

describe("project boards", () => {
  it("gives every new project a General board", async () => {
    const { ctx } = await setup();
    const made = await createProject(ctx, { name: "Android app" });
    const boards = await listBoards(ctx, made.id);
    expect(boards.map((b) => b.name)).toEqual(["General"]);
  });

  it("puts tasks on the first board unless another is named", async () => {
    const { ctx, project, statuses } = await setup();
    const [general] = await listBoards(ctx, project.id);
    const login = await createBoard(ctx, {
      projectId: project.id,
      name: "Login module",
    });

    const plain = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Plain",
    });
    const onLogin = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      boardId: login.id,
      title: "On login",
    });
    const batch = await createTasks(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      boardId: login.id,
      items: [{ title: "Batch 1" }, { title: "Batch 2" }],
    });

    expect(plain.boardId).toBe(general.id);
    expect(onLogin.boardId).toBe(login.id);
    expect(batch.every((t) => t.boardId === login.id)).toBe(true);

    const boards = await listBoards(ctx, project.id);
    const counts = Object.fromEntries(boards.map((b) => [b.name, b.taskCount]));
    expect(counts["Login module"]).toBe(3);
    expect(counts.General).toBeGreaterThanOrEqual(1);

    const cards = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    expect(cards.find((c) => c.id === onLogin.id)?.boardId).toBe(login.id);
  });

  it("lists every board of the workspace in project order, and no others", async () => {
    const { ctx, project } = await setup();
    const login = await createBoard(ctx, {
      projectId: project.id,
      name: "Login module",
    });
    const other = await createProject(ctx, { name: "Website" });

    const owner = await createUser("Elsewhere Owner");
    const elsewhere = await seedWorkspace(owner, "Elsewhere");
    const [foreign] = await listProjects(elsewhere.ctx);
    await createBoard(elsewhere.ctx, { projectId: foreign.id, name: "Secret" });

    const all = await listWorkspaceBoards(ctx);
    const forProject = all.filter((b) => b.projectId === project.id);
    expect(forProject.map((b) => b.name)).toEqual(["General", "Login module"]);
    expect(forProject[1].id).toBe(login.id);
    expect(
      all.filter((b) => b.projectId === other.id).map((b) => b.name),
    ).toEqual(["General"]);
    expect(all.some((b) => b.name === "Secret")).toBe(false);
  });

  it("lets any member add a board, and only its creator or an admin change it", async () => {
    const { ctx, workspace, project } = await setup();
    const memberFor = async (name: string) => {
      const person = await createUser(name);
      const member = await addMember(workspace, person, "member");
      return {
        user: {
          id: person.id,
          name: person.name,
          email: person.email,
          image: null,
        },
        workspace,
        member,
      };
    };
    const maya = await memberFor("Maya Member");
    const nico = await memberFor("Nico Member");
    const [general] = await listBoards(ctx, project.id);

    const mine = await createBoard(maya, {
      projectId: project.id,
      name: "Maya's module",
    });
    expect(mine.createdBy).toBe(maya.user.id);

    // Another member can't rename or delete it, nor the admin's board.
    await expect(
      renameBoard(nico, { boardId: mine.id, name: "Hijacked" }),
    ).rejects.toBeInstanceOf(UserError);
    await expect(
      deleteBoard(nico, { boardId: mine.id, moveToBoardId: general.id }),
    ).rejects.toBeInstanceOf(UserError);
    await expect(
      renameBoard(maya, { boardId: general.id, name: "Mine now" }),
    ).rejects.toBeInstanceOf(UserError);

    // The creator can; so can an admin.
    await renameBoard(maya, { boardId: mine.id, name: "Login" });
    await renameBoard(ctx, { boardId: mine.id, name: "Login module" });
    expect((await listBoards(ctx, project.id)).map((b) => b.name)).toEqual([
      "General",
      "Login module",
    ]);
    await deleteBoard(maya, { boardId: mine.id, moveToBoardId: general.id });
    expect((await listBoards(ctx, project.id)).map((b) => b.name)).toEqual([
      "General",
    ]);
  });

  it("moves a task between boards of the same project only", async () => {
    const { ctx, project, statuses } = await setup();
    const login = await createBoard(ctx, {
      projectId: project.id,
      name: "Login",
    });
    const other = await createProject(ctx, { name: "Website" });
    const [otherBoard] = await listBoards(ctx, other.id);

    const made = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Move me",
    });
    const moved = await updateTask(ctx, { taskId: made.id, boardId: login.id });
    expect(moved.boardId).toBe(login.id);

    await expect(
      updateTask(ctx, { taskId: made.id, boardId: otherBoard.id }),
    ).rejects.toThrow(/board/i);
    await expect(
      createTask(ctx, {
        projectId: project.id,
        statusId: statuses[0].id,
        boardId: otherBoard.id,
        title: "Wrong board",
      }),
    ).rejects.toThrow(/board/i);
  });

  it("renames and deletes a board, keeping its tasks", async () => {
    const { ctx, project, statuses } = await setup();
    const [general] = await listBoards(ctx, project.id);
    const temp = await createBoard(ctx, {
      projectId: project.id,
      name: "Temp",
    });
    await renameBoard(ctx, { boardId: temp.id, name: "Payments" });
    expect((await listBoards(ctx, project.id)).map((b) => b.name)).toEqual([
      "General",
      "Payments",
    ]);

    const made = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      boardId: temp.id,
      title: "Keep me",
    });

    await expect(
      deleteBoard(ctx, { boardId: temp.id, moveToBoardId: temp.id }),
    ).rejects.toThrow();

    const result = await deleteBoard(ctx, {
      boardId: temp.id,
      moveToBoardId: general.id,
    });
    expect(result.movedTasks).toBe(1);

    const boards = await listBoards(ctx, project.id);
    expect(boards.map((b) => b.name)).toEqual(["General"]);
    const cards = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    expect(cards.find((c) => c.id === made.id)?.boardId).toBe(general.id);
  });

  it("deletes a board together with its tasks when asked", async () => {
    const { ctx, project, statuses } = await setup();
    const [general] = await listBoards(ctx, project.id);
    const temp = await createBoard(ctx, {
      projectId: project.id,
      name: "Scrap",
    });
    const onTemp = await createTasks(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      boardId: temp.id,
      items: [{ title: "Gone 1" }, { title: "Gone 2" }, { title: "Gone 3" }],
    });
    // One was deleted earlier: it doesn't count, and doesn't block the delete.
    await deleteTask(ctx, onTemp[2].id);
    const keep = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      boardId: general.id,
      title: "Stays",
    });
    expect(await countBoardTasks(ctx, temp.id)).toBe(2);

    const result = await deleteBoard(ctx, {
      boardId: temp.id,
      deleteTasks: true,
    });
    expect(result).toEqual({ movedTasks: 0, deletedTasks: 2 });

    expect((await listBoards(ctx, project.id)).map((b) => b.name)).toEqual([
      "General",
    ]);
    const cards = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    const ids = cards.map((c) => c.id);
    expect(ids).toContain(keep.id);
    expect(onTemp.some((t) => ids.includes(t.id))).toBe(false);
  });

  it("never deletes a project's last board, and needs a destination to move to", async () => {
    const { ctx, project } = await setup();
    const [general] = await listBoards(ctx, project.id);
    await expect(
      deleteBoard(ctx, { boardId: general.id, deleteTasks: true }),
    ).rejects.toBeInstanceOf(UserError);
    await expect(
      deleteBoard(ctx, { boardId: general.id }),
    ).rejects.toBeInstanceOf(UserError);
    expect(await listBoards(ctx, project.id)).toHaveLength(1);
  });

  it("moves and deletes tasks in bulk, within the project and workspace only", async () => {
    const { ctx, project, statuses } = await setup();
    const [general] = await listBoards(ctx, project.id);
    const login = await createBoard(ctx, {
      projectId: project.id,
      name: "Login",
    });
    const batch = await createTasks(ctx, {
      projectId: project.id,
      statusId: statuses[1]?.id ?? statuses[0].id,
      items: [{ title: "A" }, { title: "B" }, { title: "C" }],
    });

    const other = await createProject(ctx, { name: "Website" });
    const [otherStatus] = await listStatuses(ctx, other.id);
    const elsewhere = await createTask(ctx, {
      projectId: other.id,
      statusId: otherStatus.id,
      title: "Other project",
    });

    const moved = await moveTasksToBoard(ctx, {
      taskIds: [batch[0].id, batch[1].id, elsewhere.id],
      boardId: login.id,
    });
    // The task of another project is left alone.
    expect(moved.moved).toBe(2);
    const cards = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    const boardOf = (id: string) => cards.find((c) => c.id === id)?.boardId;
    expect(boardOf(batch[0].id)).toBe(login.id);
    expect(boardOf(batch[1].id)).toBe(login.id);
    expect(boardOf(batch[2].id)).toBe(general.id);
    // Status and order are untouched.
    expect(cards.find((c) => c.id === batch[0].id)?.statusId).toBe(
      batch[0].statusId,
    );

    // Another workspace can neither move nor delete these tasks.
    const intruder = await setup();
    const [theirBoard] = await listBoards(intruder.ctx, intruder.project.id);
    await expect(
      moveTasksToBoard(intruder.ctx, {
        taskIds: [batch[2].id],
        boardId: login.id,
      }),
    ).rejects.toBeInstanceOf(UserError);
    expect(
      (
        await moveTasksToBoard(intruder.ctx, {
          taskIds: [batch[2].id],
          boardId: theirBoard.id,
        })
      ).moved,
    ).toBe(0);
    expect((await deleteTasks(intruder.ctx, [batch[2].id])).deleted).toBe(0);

    const deleted = await deleteTasks(ctx, [batch[0].id, batch[2].id]);
    expect(deleted.deleted).toBe(2);
    const left = (
      await listTasks(ctx, { projectId: project.id, includeCompleted: true })
    ).map((c) => c.id);
    expect(left).toContain(batch[1].id);
    expect(left).not.toContain(batch[0].id);
    expect(left).not.toContain(batch[2].id);
    // Deleting again is a no-op.
    expect((await deleteTasks(ctx, [batch[0].id])).deleted).toBe(0);
  });

  it("keeps boards private to their workspace", async () => {
    const a = await setup();
    const b = await setup();
    const secret = await createBoard(a.ctx, {
      projectId: a.project.id,
      name: "Secret",
    });

    // Another workspace can't see, rename or delete it, or put tasks on it.
    expect(await listBoards(b.ctx, a.project.id)).toEqual([]);
    await expect(
      renameBoard(b.ctx, { boardId: secret.id, name: "Hacked" }),
    ).rejects.toBeInstanceOf(UserError);
    expect(
      (await listBoards(a.ctx, a.project.id)).find((x) => x.id === secret.id)
        ?.name,
    ).toBe("Secret");
    const [bBoard] = await listBoards(b.ctx, b.project.id);
    await expect(
      deleteBoard(b.ctx, { boardId: secret.id, moveToBoardId: bBoard.id }),
    ).rejects.toThrow();
    await expect(
      createTask(b.ctx, {
        projectId: b.project.id,
        statusId: b.statuses[0].id,
        boardId: secret.id,
        title: "Sneaky",
      }),
    ).rejects.toThrow(/board/i);
  });

  it("removes a project's boards along with the project", async () => {
    const { ctx } = await setup();
    const made = await createProject(ctx, { name: "Short-lived" });
    const extra = await createBoard(ctx, { projectId: made.id, name: "Extra" });
    const [todo] = await listStatuses(ctx, made.id);
    await createTask(ctx, {
      projectId: made.id,
      statusId: todo.id,
      boardId: extra.id,
      title: "Goes too",
    });
    await deleteProject(ctx, made.id);
    expect(await listBoards(ctx, made.id)).toEqual([]);
  });
});
