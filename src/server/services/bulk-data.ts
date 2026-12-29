import "server-only";
import type { MembershipContext } from "@/server/auth-guard";
import { listMembers } from "./members";
import { listProjects, listStatuses } from "./projects";
import { listTaskTypes } from "./task-types";

export type BulkProject = {
  id: string;
  name: string;
  statuses: { id: string; name: string }[];
};

/** What the Quick Capture and Import screens need to offer choices. */
export async function loadBulkData(ctx: MembershipContext) {
  const [projects, members, taskTypes] = await Promise.all([
    listProjects(ctx),
    listMembers(ctx),
    listTaskTypes(ctx),
  ]);
  const withStatuses: BulkProject[] = await Promise.all(
    projects.map(async (p) => ({
      id: p.id,
      name: p.name,
      statuses: (await listStatuses(ctx, p.id)).map((s) => ({
        id: s.id,
        name: s.name,
      })),
    })),
  );
  return {
    projects: withStatuses.filter((p) => p.statuses.length > 0),
    members: members.map((m) => ({
      userId: m.userId,
      name: m.name,
      email: m.email,
    })),
    taskTypes: taskTypes.map((t) => ({ id: t.id, name: t.name })),
  };
}

export type BulkData = Awaited<ReturnType<typeof loadBulkData>>;
