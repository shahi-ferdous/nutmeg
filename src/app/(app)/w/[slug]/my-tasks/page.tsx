import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClockIcon, CalendarIcon } from "lucide-react";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";
import { deadlineTone, formatDeadline } from "@/lib/format";
import { requireMembership } from "@/server/auth-guard";
import {
  listProjects,
  listWorkspaceStatuses,
} from "@/server/services/projects";
import { listMyTasks } from "@/server/services/tasks";

export const metadata: Metadata = { title: "My Tasks" };

function bucketFor(deadline: Date | null, isDone: boolean): string {
  if (isDone) return "Completed";
  if (!deadline) return "No deadline";
  const tone = deadlineTone(deadline);
  if (tone === "overdue") return "Overdue";
  if (tone === "today") return "Today";
  const days = (deadline.getTime() - Date.now()) / 86_400_000;
  if (days <= 7) return "This week";
  return "Later";
}

const BUCKET_ORDER = [
  "Overdue",
  "Today",
  "This week",
  "Later",
  "No deadline",
  "Completed",
];

export default async function MyTasksPage(
  props: PageProps<"/w/[slug]/my-tasks">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);

  const [tasks, projects, statuses] = await Promise.all([
    listMyTasks(ctx),
    listProjects(ctx),
    listWorkspaceStatuses(ctx),
  ]);

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  const statusById = new Map(statuses.map((s) => [s.id, s]));

  const grouped = new Map<string, typeof tasks>();
  for (const task of tasks) {
    const status = statusById.get(task.statusId);
    const bucket = bucketFor(task.deadline, status?.category === "done");
    const list = grouped.get(bucket) ?? [];
    list.push(task);
    grouped.set(bucket, list);
  }

  const buckets = BUCKET_ORDER.filter((bucket) => grouped.has(bucket));

  return (
    <div className="flex min-h-svh flex-col">
      <WorkspaceHeader
        title="My Tasks"
        subtitle={`${tasks.length} task${tasks.length === 1 ? "" : "s"} assigned to you`}
      />

      <div className="mx-auto w-full max-w-4xl flex-1 p-4">
        {tasks.length === 0 ? (
          <div className="flex h-64 items-center justify-center">
            <Empty>
              <EmptyTitle>Nothing assigned to you</EmptyTitle>
              <EmptyDescription>
                Tasks assigned to you across every project will appear here.
              </EmptyDescription>
            </Empty>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {buckets.map((bucket) => (
              <section key={bucket} className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClockIcon className="size-4 text-muted-foreground" />
                  <h2 className="text-sm font-medium">{bucket}</h2>
                  <span className="text-xs text-muted-foreground">
                    {grouped.get(bucket)?.length}
                  </span>
                </div>
                <ul className="flex flex-col overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
                  {(grouped.get(bucket) ?? []).map((task) => {
                    const status = statusById.get(task.statusId);
                    const tone = deadlineTone(task.deadline);
                    return (
                      <li
                        key={task.id}
                        className="flex items-center gap-3 border-b border-border/50 px-3 py-2.5 last:border-b-0"
                      >
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: status?.color ?? "#94a3b8",
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {task.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {projectNames.get(task.projectId) ?? "Project"}
                            {status ? ` · ${status.name}` : ""}
                          </p>
                        </div>
                        {task.taskType ? (
                          <Badge
                            variant="secondary"
                            className="hidden gap-1 text-[11px] font-normal sm:inline-flex"
                            style={{
                              backgroundColor: `color-mix(in oklch, ${task.taskType.color} 16%, transparent)`,
                              color: task.taskType.color,
                            }}
                          >
                            {task.taskType.name}
                          </Badge>
                        ) : null}
                        {task.deadline ? (
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1 text-xs",
                              tone === "overdue" && "text-destructive",
                              tone === "today" && "text-brand",
                              tone === "normal" && "text-muted-foreground",
                              tone === "soon" && "text-muted-foreground",
                            )}
                          >
                            <CalendarIcon className="size-3" />
                            {formatDeadline(task.deadline)}
                          </span>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="shrink-0"
                          asChild
                        >
                          <Link href={`/w/${slug}/p/${task.projectId}`}>
                            Open
                          </Link>
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
