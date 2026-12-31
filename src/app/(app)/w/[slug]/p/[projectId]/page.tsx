import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { ProjectView } from "@/components/tasks/project-view";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { requireMembership } from "@/server/auth-guard";
import { getProject, listStatuses } from "@/server/services/projects";
import { listMembers } from "@/server/services/members";
import { listTaskTypes } from "@/server/services/task-types";
import { listTasks } from "@/server/services/tasks";
import { listBoards } from "@/server/services/boards";
import { parseFilter, parseSort } from "@/lib/task-filters";

export async function generateMetadata(
  props: PageProps<"/w/[slug]/p/[projectId]">,
): Promise<Metadata> {
  const { slug, projectId } = await props.params;
  const ctx = await requireMembership(slug);
  const project = await getProject(ctx, projectId);
  return { title: project?.name ?? "Project" };
}

export default async function ProjectPage(
  props: PageProps<"/w/[slug]/p/[projectId]">,
) {
  const { slug, projectId } = await props.params;
  const searchParams = await props.searchParams;
  const ctx = await requireMembership(slug);

  const project = await getProject(ctx, projectId);
  if (!project) notFound();

  const [statuses, tasks, members, taskTypes, boards] = await Promise.all([
    listStatuses(ctx, projectId),
    listTasks(ctx, { projectId, includeCompleted: true }),
    listMembers(ctx),
    listTaskTypes(ctx),
    listBoards(ctx, projectId),
  ]);

  const view = searchParams.view === "list" ? "list" : "board";
  const taskParam =
    typeof searchParams.task === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      searchParams.task,
    )
      ? searchParams.task
      : null;
  const boardParam =
    searchParams.board === "all"
      ? "all"
      : (boards.find((item) => item.id === searchParams.board)?.id ??
        boards[0]?.id ??
        "all");

  return (
    <div className="flex h-svh flex-col">
      <WorkspaceHeader
        // Boards are picked in the sidebar; the header says which one is open.
        title={
          <>
            {project.name}
            <span className="font-normal text-muted-foreground">
              {" / "}
              {boardParam === "all"
                ? "All boards"
                : (boards.find((item) => item.id === boardParam)?.name ?? "")}
            </span>
          </>
        }
        subtitle={project.description ?? undefined}
      />
      <div className="min-h-0 flex-1">
        {statuses.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6">
            <Empty>
              <EmptyTitle>This project has no statuses</EmptyTitle>
              <EmptyDescription>
                An admin needs to add at least one status before tasks can be
                created.
              </EmptyDescription>
            </Empty>
          </div>
        ) : (
          <ProjectView
            // A fresh board (and filter) for each project.
            key={projectId}
            slug={slug}
            statuses={statuses}
            boards={boards.map((item) => ({
              id: item.id,
              name: item.name,
              taskCount: item.taskCount,
            }))}
            tasks={tasks}
            members={members.map((member) => ({
              userId: member.userId,
              name: member.name,
              image: member.image,
            }))}
            taskTypes={taskTypes}
            view={view}
            openTaskId={taskParam}
            initialFilter={parseFilter({
              type: searchParams.type,
              assignee: searchParams.assignee,
            })}
            initialBoard={boardParam}
            initialSort={parseSort(searchParams.sort)}
            currentUserId={ctx.user.id}
            isAdmin={ctx.member.role === "admin"}
          />
        )}
      </div>
    </div>
  );
}
