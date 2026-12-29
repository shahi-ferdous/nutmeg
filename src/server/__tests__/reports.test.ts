import { describe, expect, it } from "vitest";
import { listProjects, listStatuses } from "@/server/services/projects";
import {
  dayInZone,
  getWorkloadReport,
  lastDays,
  normalizeRange,
  normalizeTimeZone,
} from "@/server/services/reports";
import { createTask, moveTask, updateTask } from "@/server/services/tasks";
import { addMember, createUser, seedWorkspace } from "@/test/factories";
import { ownerDb } from "@/test/owner-db";

async function setup() {
  const owner = await createUser("Owner");
  const seeded = await seedWorkspace(owner, "Acme");
  const priya = await createUser("Priya");
  await addMember(seeded.workspace, priya, "member");
  const project = (await listProjects(seeded.ctx))[0];
  const statuses = await listStatuses(seeded.ctx, project.id);
  const todo = statuses.find((s) => s.category === "todo")!;
  const done = statuses.find((s) => s.category === "done")!;
  const make = (title: string, assigneeId?: string) =>
    createTask(seeded.ctx, {
      projectId: project.id,
      statusId: todo.id,
      title,
      assigneeId,
    });
  return { ...seeded, owner, priya, project, todo, done, make };
}

const row = (r: Awaited<ReturnType<typeof getWorkloadReport>>, id: string) =>
  r.rows.find((x) => x.userId === id)!;

describe("completion tracking", () => {
  it("stamps who finished a task and clears it when reopened", async () => {
    const s = await setup();
    const t = await s.make("Fix login", s.priya.id);
    expect(t.completedAt).toBeNull();

    const finished = await moveTask(s.ctx, {
      taskId: t.id,
      statusId: s.done.id,
    });
    expect(finished.completedAt).toBeInstanceOf(Date);
    expect(finished.completedBy).toBe(s.priya.id);

    const reopened = await updateTask(s.ctx, {
      taskId: t.id,
      statusId: s.todo.id,
    });
    expect(reopened.completedAt).toBeNull();
    expect(reopened.completedBy).toBeNull();
  });

  it("keeps the original completion when a done task is edited", async () => {
    const s = await setup();
    const t = await s.make("Docs", s.priya.id);
    const finished = await moveTask(s.ctx, {
      taskId: t.id,
      statusId: s.done.id,
    });
    const edited = await updateTask(s.ctx, {
      taskId: t.id,
      title: "Docs v2",
      statusId: s.done.id,
      assigneeId: s.owner.id,
    });
    expect(edited.completedAt?.getTime()).toBe(finished.completedAt?.getTime());
    expect(edited.completedBy).toBe(s.priya.id);
  });

  it("stamps tasks created directly in a done status", async () => {
    const s = await setup();
    const t = await createTask(s.ctx, {
      projectId: s.project.id,
      statusId: s.done.id,
      title: "Already done",
      assigneeId: s.priya.id,
    });
    expect(t.completedBy).toBe(s.priya.id);
  });
});

describe("workload report", () => {
  it("counts open, overdue and completed work per member", async () => {
    const s = await setup();
    await s.make("Open 1", s.priya.id);
    const late = await s.make("Late", s.priya.id);
    await updateTask(s.ctx, {
      taskId: late.id,
      deadline: new Date(Date.now() - 86_400_000),
    });
    await s.make("Nobody's");
    const finished = await s.make("Finished", s.priya.id);
    await moveTask(s.ctx, { taskId: finished.id, statusId: s.done.id });

    const report = await getWorkloadReport(s.ctx, {
      range: 7,
      timeZone: "UTC",
    });
    const priya = row(report, s.priya.id);
    expect(priya.open).toBe(2);
    expect(priya.overdue).toBe(1);
    expect(priya.completedToday).toBe(1);
    expect(priya.completedInRange).toBe(1);
    expect(priya.completedAllTime).toBe(1);
    expect(priya.daily).toHaveLength(7);
    expect(priya.daily[6]).toBe(1);
    expect(row(report, s.owner.id).open).toBe(0);
    expect(report.unassignedOpen).toBe(1);
    expect(report.totals.open).toBe(2);
    expect(report.rows.map((r) => r.name)).toEqual(["Owner", "Priya"]);
  });

  it("buckets completions by day in the viewer's time zone", async () => {
    const s = await setup();
    const t = await s.make("Night owl", s.priya.id);
    await moveTask(s.ctx, { taskId: t.id, statusId: s.done.id });
    // 23:30 UTC three days ago is already "the next day" in Tokyo.
    const when = new Date(Date.now() - 3 * 86_400_000);
    when.setUTCHours(23, 30, 0, 0);
    await ownerDb`UPDATE task SET completed_at = ${when} WHERE id = ${t.id}`;

    const utc = await getWorkloadReport(s.ctx, { range: 14, timeZone: "UTC" });
    const tokyo = await getWorkloadReport(s.ctx, {
      range: 14,
      timeZone: "Asia/Tokyo",
    });
    const dayUtc = dayInZone(when, "UTC");
    const dayTokyo = dayInZone(when, "Asia/Tokyo");
    expect(dayUtc).not.toBe(dayTokyo);
    expect(row(utc, s.priya.id).daily[utc.days.indexOf(dayUtc)]).toBe(1);
    expect(row(tokyo, s.priya.id).daily[tokyo.days.indexOf(dayTokyo)]).toBe(1);
    // Older than today, so not "completed today" but still in range and all time.
    expect(row(utc, s.priya.id).completedToday).toBe(0);
    expect(row(utc, s.priya.id).completedInRange).toBe(1);
  });

  it("ignores deleted tasks and other workspaces", async () => {
    const a = await setup();
    const b = await setup();
    const t = await a.make("Gone", a.priya.id);
    await moveTask(a.ctx, { taskId: t.id, statusId: a.done.id });
    const other = await b.make("Theirs", b.priya.id);
    await moveTask(b.ctx, { taskId: other.id, statusId: b.done.id });
    await ownerDb`UPDATE task SET deleted_at = now() WHERE id = ${t.id}`;

    const report = await getWorkloadReport(a.ctx, {
      range: 7,
      timeZone: "UTC",
    });
    expect(row(report, a.priya.id).completedAllTime).toBe(0);
    expect(report.rows.every((r) => r.userId !== b.priya.id)).toBe(true);
  });
});

describe("helpers", () => {
  it("validates input", () => {
    expect(normalizeRange("30")).toBe(30);
    expect(normalizeRange("999")).toBe(7);
    expect(normalizeTimeZone("Europe/London")).toBe("Europe/London");
    expect(normalizeTimeZone("Not/AZone")).toBe("UTC");
    expect(normalizeTimeZone(undefined)).toBe("UTC");
  });

  it("lists consecutive days ending today", () => {
    const days = lastDays(3, "UTC", new Date("2026-03-01T10:00:00Z"));
    expect(days).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
  });
});
