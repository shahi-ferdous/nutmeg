import { describe, expect, it } from "vitest";
import {
  createProject,
  listProjects,
  listStatuses,
} from "@/server/services/projects";
import {
  createTask,
  createTasks,
  deleteTask,
  listTasks,
  moveTask,
  searchTasks,
  updateTask,
} from "@/server/services/tasks";
import { createUser, seedWorkspace } from "@/test/factories";

async function setup() {
  const owner = await createUser("Owner");
  const seeded = await seedWorkspace(owner, "Acme");
  const projects = await listProjects(seeded.ctx);
  const project = projects[0];
  const statuses = await listStatuses(seeded.ctx, project.id);
  return { owner, ...seeded, project, statuses };
}

describe("tasks", () => {
  it("puts new tasks at the top of their column", async () => {
    const { ctx, project, statuses } = await setup();
    const todo = statuses[0];

    const first = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "First",
    });
    const second = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "Second",
    });

    expect(second.rank).toBeLessThan(first.rank);

    const tasks = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    expect(tasks.map((task) => task.title)).toEqual(["Second", "First"]);
  });

  it("moves a task between columns and reorders within one", async () => {
    const { ctx, project, statuses } = await setup();
    const [todo, inProgress] = statuses;

    // New tasks go on top, so creating C, B, A gives a column of A, B, C.
    const c = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "C",
    });
    const b = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "B",
    });
    const a = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "A",
    });
    expect(
      (
        await listTasks(ctx, { projectId: project.id, includeCompleted: true })
      ).map((task) => task.title),
    ).toEqual(["A", "B", "C"]);

    // A, B, C -> A, C, B
    await moveTask(ctx, {
      taskId: c.id,
      statusId: todo.id,
      beforeTaskId: a.id,
      afterTaskId: b.id,
    });

    let order = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    expect(order.map((task) => task.title)).toEqual(["A", "C", "B"]);

    // Move C to the front of another column.
    await moveTask(ctx, {
      taskId: c.id,
      statusId: inProgress.id,
      beforeTaskId: null,
      afterTaskId: null,
    });

    order = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    const cTask = order.find((task) => task.id === c.id);
    expect(cTask?.statusId).toBe(inProgress.id);
  });

  it("keeps ordering stable across many midpoint inserts", async () => {
    const { ctx, project, statuses } = await setup();
    const todo = statuses[0];

    const right = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "Right",
    });
    const left = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "Left",
    });

    let previousBefore = left.id;
    for (let index = 0; index < 40; index++) {
      const inserted = await createTask(ctx, {
        projectId: project.id,
        statusId: todo.id,
        title: `Mid ${index}`,
      });
      await moveTask(ctx, {
        taskId: inserted.id,
        statusId: todo.id,
        beforeTaskId: previousBefore,
        afterTaskId: right.id,
      });
      previousBefore = inserted.id;
    }

    const tasks = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    const ranks = tasks.map((task) => task.rank);
    const sorted = [...ranks].sort((x, y) => x - y);
    expect(ranks).toEqual(sorted);

    const titles = tasks.map((task) => task.title);
    expect(titles[0]).toBe("Left");
    expect(titles[titles.length - 1]).toBe("Right");
  });

  it("updates fields and soft-deletes", async () => {
    const { ctx, project, statuses } = await setup();
    const task = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Draft",
    });

    const updated = await updateTask(ctx, {
      taskId: task.id,
      title: "Final",
      deadline: new Date("2030-01-01T00:00:00Z"),
    });
    expect(updated.title).toBe("Final");
    expect(updated.deadline?.toISOString()).toBe("2030-01-01T00:00:00.000Z");

    await deleteTask(ctx, task.id);
    const remaining = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    expect(remaining).toHaveLength(0);
  });

  it("refuses a status from another project", async () => {
    const { ctx, project } = await setup();
    const other = await createProject(ctx, { name: "Other" });
    const otherStatuses = await listStatuses(ctx, other.id);

    await expect(
      createTask(ctx, {
        projectId: project.id,
        statusId: otherStatuses[0].id,
        title: "Mismatch",
      }),
    ).rejects.toThrow();
  });

  it("search excludes the task being edited", async () => {
    const { ctx, project, statuses } = await setup();
    const alpha = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Alpha",
    });
    await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Alphabet",
    });

    const results = await searchTasks(ctx, "Alpha", alpha.id);
    expect(results.map((task) => task.title)).toEqual(["Alphabet"]);
  });

  it("workspace search spans projects, hides deleted tasks and other workspaces", async () => {
    const { ctx, project, statuses } = await setup();
    const other = await createProject(ctx, { name: "Backend" });
    const otherStatuses = await listStatuses(ctx, other.id);

    const kept = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Login page crashes",
    });
    await createTask(ctx, {
      projectId: other.id,
      statusId: otherStatuses[0].id,
      title: "Login API returns 500",
    });
    const removed = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Login typo",
    });
    await deleteTask(ctx, removed.id);

    // Same title in a different workspace must never show up.
    const stranger = await setup();
    await createTask(stranger.ctx, {
      projectId: stranger.project.id,
      statusId: stranger.statuses[0].id,
      title: "Login secret",
    });

    const results = await searchTasks(ctx, "login");
    expect(results.map((task) => task.title).sort()).toEqual([
      "Login API returns 500",
      "Login page crashes",
    ]);
    const hit = results.find((task) => task.id === kept.id);
    expect(hit?.projectName).toBe(project.name);
    expect(hit?.statusName).toBe(statuses[0].name);
  });

  it("search ignores LIKE wildcards in the term", async () => {
    const { ctx, project, statuses } = await setup();
    await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Anything",
    });
    expect(await searchTasks(ctx, "%")).toHaveLength(1);
  });
});

describe("createTasks (batch)", () => {
  it("adds the batch on top of existing tasks, in order", async () => {
    const { ctx, project, statuses } = await setup();
    const existing = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Existing",
    });
    const made = await createTasks(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      items: [{ title: "A" }, { title: "B" }, { title: "C" }],
    });
    expect(made.map((t) => t.title)).toEqual(["A", "B", "C"]);
    expect(made[2].rank).toBeLessThan(existing.rank);
    expect(made[1].rank).toBeGreaterThan(made[0].rank);
    expect(made[2].rank).toBeGreaterThan(made[1].rank);
    const column = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    expect(column.map((t) => t.title)).toEqual(["A", "B", "C", "Existing"]);
  });

  it("is all or nothing when an item is invalid", async () => {
    const { ctx, project, statuses } = await setup();
    await expect(
      createTasks(ctx, {
        projectId: project.id,
        statusId: statuses[0].id,
        items: [
          { title: "Fine" },
          { title: "Bad", assigneeId: "not-a-member" },
        ],
      }),
    ).rejects.toThrow(/assignee/i);
    expect(await listTasks(ctx, { projectId: project.id })).toHaveLength(0);
  });

  it("rejects a project from another workspace and oversize batches", async () => {
    const a = await setup();
    const otherOwner = await createUser("Other");
    const other = await seedWorkspace(otherOwner, "Other");
    const otherProject = (await listProjects(other.ctx))[0];
    await expect(
      createTasks(a.ctx, {
        projectId: otherProject.id,
        statusId: a.statuses[0].id,
        items: [{ title: "x" }],
      }),
    ).rejects.toThrow();
    await expect(
      createTasks(a.ctx, {
        projectId: a.project.id,
        statusId: a.statuses[0].id,
        items: Array.from({ length: 201 }, (_, i) => ({ title: `t${i}` })),
      }),
    ).rejects.toThrow(/at most/i);
  });
});
