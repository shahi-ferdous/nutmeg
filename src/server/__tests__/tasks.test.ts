import { describe, expect, it } from "vitest";
import {
  createProject,
  listProjects,
  listStatuses,
} from "@/server/services/projects";
import {
  createTask,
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
  it("creates tasks ordered within a column", async () => {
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

    expect(second.rank).toBeGreaterThan(first.rank);

    const tasks = await listTasks(ctx, {
      projectId: project.id,
      includeCompleted: true,
    });
    expect(tasks.map((task) => task.title)).toEqual(["First", "Second"]);
  });

  it("moves a task between columns and reorders within one", async () => {
    const { ctx, project, statuses } = await setup();
    const [todo, inProgress] = statuses;

    const a = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "A",
    });
    const b = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "B",
    });
    const c = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "C",
    });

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

    const left = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "Left",
    });
    const right = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "Right",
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
});
