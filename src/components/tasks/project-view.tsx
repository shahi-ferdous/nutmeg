"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { LayoutGridIcon, ListIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Board, groupTasks, type BoardColumns } from "@/components/board/board";
import { CreateTaskDialog } from "@/components/tasks/create-task-dialog";
import { TaskFilters } from "@/components/tasks/task-filters";
import { TaskList } from "@/components/tasks/task-list";
import { TaskSheet } from "@/components/tasks/task-sheet";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  isFilterActive,
  matchesFilter,
  writeFilter,
  type TaskFilter,
} from "@/lib/task-filters";
import { moveTaskAction } from "@/server/actions/tasks";
import type { Status, TaskType } from "@/server/db/schema";
import type { TaskCardData } from "@/server/services/tasks";
import type { BoardMember } from "@/components/board/board";

export function ProjectView({
  slug,
  statuses,
  tasks,
  members,
  taskTypes,
  view,
  currentUserId,
  isAdmin,
  openTaskId = null,
  initialFilter,
}: {
  slug: string;
  statuses: Status[];
  tasks: TaskCardData[];
  members: BoardMember[];
  taskTypes: TaskType[];
  view: "board" | "list";
  currentUserId: string;
  isAdmin: boolean;
  /** From `?task=`: open this task's panel (search results link here). */
  openTaskId?: string | null;
  /** From `?type=` and `?assignee=`. */
  initialFilter: TaskFilter;
}) {
  const router = useRouter();
  const [columns, setColumns] = useState<BoardColumns>(() =>
    groupTasks(tasks, statuses),
  );
  const [seed, setSeed] = useState({ tasks, statuses });
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    openTaskId,
  );
  const [seenOpenTaskId, setSeenOpenTaskId] = useState(openTaskId);
  const [createFor, setCreateFor] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState(view);
  const [filter, setFilter] = useState<TaskFilter>(initialFilter);
  const filtering = isFilterActive(filter);

  // Reseed the local board when the server sends fresh data. Adjusting state
  // during render is the recommended alternative to syncing it in an effect.
  if (seed.tasks !== tasks || seed.statuses !== statuses) {
    setSeed({ tasks, statuses });
    setColumns(groupTasks(tasks, statuses));
  }

  // A new `?task=` (e.g. picked from the search palette while already on this
  // project) opens that task. Adjusting state during render, as above.
  if (seenOpenTaskId !== openTaskId) {
    setSeenOpenTaskId(openTaskId);
    if (openTaskId) setSelectedTaskId(openTaskId);
  }

  const allTasks = Object.values(columns).flat();

  // The board and list only see matching tasks. The full set stays in
  // `columns`, so clearing a filter brings everything back unchanged.
  const visibleColumns = useMemo(() => {
    if (!filtering) return columns;
    const out: BoardColumns = {};
    for (const [statusId, items] of Object.entries(columns)) {
      out[statusId] = items.filter((task) => matchesFilter(task, filter));
    }
    return out;
  }, [columns, filter, filtering]);
  const visibleTasks = useMemo(
    () => Object.values(visibleColumns).flat(),
    [visibleColumns],
  );

  // While dragging, the board hands back its (filtered) columns. Put the
  // hidden tasks back in so nothing is lost.
  function handleVisibleColumnsChange(next: BoardColumns) {
    if (!filtering) {
      setColumns(next);
      return;
    }
    setColumns((prev) => {
      const merged: BoardColumns = {};
      for (const status of statuses) {
        const hidden = (prev[status.id] ?? []).filter(
          (task) => !matchesFilter(task, filter),
        );
        merged[status.id] = [...(next[status.id] ?? []), ...hidden];
      }
      return merged;
    });
  }

  function changeFilter(next: TaskFilter) {
    setFilter(next);
    const params = new URLSearchParams(window.location.search);
    writeFilter(params, next);
    const query = params.toString();
    router.replace(query ? `?${query}` : window.location.pathname, {
      scroll: false,
    });
  }

  function closeTask() {
    setSelectedTaskId(null);
    if (new URLSearchParams(window.location.search).has("task")) {
      const params = new URLSearchParams(window.location.search);
      params.delete("task");
      const query = params.toString();
      router.replace(query ? `?${query}` : window.location.pathname, {
        scroll: false,
      });
    }
  }

  const revert = useCallback(() => {
    setColumns(groupTasks(tasks, statuses));
  }, [tasks, statuses]);

  async function handleMove(
    taskId: string,
    statusId: string,
    beforeTaskId: string | null,
    afterTaskId: string | null,
  ) {
    const snapshot = columns;
    const result = await moveTaskAction({
      slug,
      taskId,
      statusId,
      beforeTaskId,
      afterTaskId,
    });
    if (!result.ok) {
      setColumns(snapshot);
      toast.error(result.error);
      return;
    }
    // Sorting by rank also slots the moved task back among any tasks the
    // filter is hiding.
    setColumns((prev) => ({
      ...prev,
      [statusId]: (prev[statusId] ?? [])
        .map((task) =>
          task.id === taskId ? { ...task, rank: result.data.rank } : task,
        )
        .sort((a, b) => a.rank - b.rank),
    }));
  }

  function handleTaskCreated(task: TaskCardData) {
    setColumns((prev) => {
      const existing = prev[task.statusId] ?? [];
      if (existing.some((item) => item.id === task.id)) return prev;
      return { ...prev, [task.statusId]: [...existing, task] };
    });
    if (filtering && !matchesFilter(task, filter)) {
      toast.info("The new task is hidden by your filters.", {
        action: {
          label: "Clear filters",
          onClick: () => changeFilter({ types: [], assignees: [] }),
        },
      });
    }
  }

  function handleTaskUpdated(patch: Partial<TaskCardData> & { id: string }) {
    setColumns((prev) => {
      const next: BoardColumns = {};
      for (const [statusId, items] of Object.entries(prev)) {
        next[statusId] = items
          .filter((item) => item.id !== patch.id)
          .concat(
            items
              .filter((item) => item.id === patch.id)
              .map((item) => ({ ...item, ...patch })),
          );
      }
      // Re-bucket moved tasks.
      const flat = Object.values(next).flat();
      const regrouped: BoardColumns = {};
      for (const status of statuses) regrouped[status.id] = [];
      for (const task of flat) {
        (regrouped[task.statusId] ??= []).push(task);
      }
      return regrouped;
    });
  }

  function handleTaskDeleted(taskId: string) {
    setColumns((prev) => {
      const next: BoardColumns = {};
      for (const [statusId, items] of Object.entries(prev)) {
        next[statusId] = items.filter((item) => item.id !== taskId);
      }
      return next;
    });
  }

  function changeView(next: string) {
    const value = next === "list" ? "list" : "board";
    setCurrentView(value);
    const params = new URLSearchParams(window.location.search);
    params.set("view", value);
    router.replace(`?${params.toString()}`, { scroll: false });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2">
        <Tabs value={currentView} onValueChange={changeView}>
          <TabsList>
            <TabsTrigger value="board">
              <LayoutGridIcon />
              Board
            </TabsTrigger>
            <TabsTrigger value="list">
              <ListIcon />
              List
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <TaskFilters
          filter={filter}
          onChange={changeFilter}
          taskTypes={taskTypes}
          members={members}
          currentUserId={currentUserId}
        />
        <span className="text-xs text-muted-foreground tabular-nums">
          {filtering
            ? `${visibleTasks.length} of ${allTasks.length}`
            : `${allTasks.length} task${allTasks.length === 1 ? "" : "s"}`}
        </span>
        <Button
          size="sm"
          className="ml-auto"
          onClick={() => setCreateFor(statuses[0]?.id ?? null)}
          disabled={statuses.length === 0}
        >
          <PlusIcon />
          New task
        </Button>
      </div>

      <div className="min-h-0 flex-1">
        {currentView === "board" ? (
          <Board
            statuses={statuses}
            columns={visibleColumns}
            onColumnsChange={handleVisibleColumnsChange}
            onMove={handleMove}
            onOpenTask={setSelectedTaskId}
            onAddTask={setCreateFor}
            onRevert={revert}
          />
        ) : (
          <TaskList
            slug={slug}
            statuses={statuses}
            tasks={visibleTasks}
            members={members}
            onOpenTask={setSelectedTaskId}
            onUpdated={handleTaskUpdated}
          />
        )}
      </div>

      <TaskSheet
        slug={slug}
        taskId={selectedTaskId}
        statuses={statuses}
        members={members}
        taskTypes={taskTypes}
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        onClose={closeTask}
        onUpdated={handleTaskUpdated}
        onDeleted={handleTaskDeleted}
      />

      <CreateTaskDialog
        slug={slug}
        statuses={statuses}
        members={members}
        taskTypes={taskTypes}
        statusId={createFor}
        onOpenChange={(open) => {
          if (!open) setCreateFor(null);
        }}
        onCreated={handleTaskCreated}
      />
    </div>
  );
}
