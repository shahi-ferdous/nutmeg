"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import {
  ArrowDownUpIcon,
  LayoutGridIcon,
  ListIcon,
  PlusIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Board, groupTasks, type BoardColumns } from "@/components/board/board";
import {
  BoardTabs,
  type BoardOption,
  type BoardSelection,
} from "@/components/tasks/board-tabs";
import { CreateTaskDialog } from "@/components/tasks/create-task-dialog";
import { TaskFilters } from "@/components/tasks/task-filters";
import { TaskList } from "@/components/tasks/task-list";
import { TaskSheet } from "@/components/tasks/task-sheet";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  isFilterActive,
  matchesFilter,
  parseSort,
  writeFilter,
  type TaskFilter,
  type TaskSort,
} from "@/lib/task-filters";
import { moveTaskAction } from "@/server/actions/tasks";
import type { Status, TaskType } from "@/server/db/schema";
import type { TaskCardData } from "@/server/services/tasks";
import type { BoardMember } from "@/components/board/board";

function byRank(columns: BoardColumns): BoardColumns {
  const out: BoardColumns = {};
  for (const [id, items] of Object.entries(columns)) {
    out[id] = [...items].sort((a, b) => a.rank - b.rank);
  }
  return out;
}

function replaceQuery(
  router: ReturnType<typeof useRouter>,
  edit: (params: URLSearchParams) => void,
) {
  const params = new URLSearchParams(window.location.search);
  edit(params);
  const query = params.toString();
  router.replace(query ? `?${query}` : window.location.pathname, {
    scroll: false,
  });
}

export function ProjectView({
  slug,
  projectId,
  statuses,
  tasks,
  boards,
  members,
  taskTypes,
  view,
  currentUserId,
  isAdmin,
  openTaskId = null,
  initialFilter,
  initialBoard,
  initialSort,
}: {
  slug: string;
  projectId: string;
  statuses: Status[];
  tasks: TaskCardData[];
  boards: BoardOption[];
  members: BoardMember[];
  taskTypes: TaskType[];
  view: "board" | "list";
  currentUserId: string;
  isAdmin: boolean;
  /** From `?task=`: open this task's panel (search results link here). */
  openTaskId?: string | null;
  /** From `?type=` and `?assignee=`. */
  initialFilter: TaskFilter;
  /** From `?board=`; the first board when absent. */
  initialBoard: BoardSelection;
  /** From `?sort=`. */
  initialSort: TaskSort;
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
  const [selectedBoard, setSelectedBoard] =
    useState<BoardSelection>(initialBoard);
  const [sort, setSort] = useState<TaskSort>(initialSort);
  const [seenInitialBoard, setSeenInitialBoard] = useState(initialBoard);

  // A board picked in the sidebar while this project is open arrives as a new
  // `?board=`. Adjusting state during render, as with `?task=` below.
  if (seenInitialBoard !== initialBoard) {
    setSeenInitialBoard(initialBoard);
    setSelectedBoard(initialBoard);
  }

  // A board that was deleted (or a stale link) falls back to the first one.
  const boardId: BoardSelection =
    selectedBoard === "all" || boards.some((b) => b.id === selectedBoard)
      ? selectedBoard
      : (boards[0]?.id ?? "all");
  const filtering = isFilterActive(filter);
  const narrowing = filtering || boardId !== "all";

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

  const isVisible = useCallback(
    (task: TaskCardData) =>
      (boardId === "all" || task.boardId === boardId) &&
      matchesFilter(task, filter),
    [boardId, filter],
  );

  const boardCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const task of allTasks) {
      counts[task.boardId] = (counts[task.boardId] ?? 0) + 1;
    }
    return counts;
  }, [allTasks]);

  // The board and list only see the selected board's matching tasks, in the
  // chosen order. The full set stays in `columns`, so switching board or
  // clearing a filter brings everything back unchanged.
  const visibleColumns = useMemo(() => {
    if (!narrowing && sort === "manual") return columns;
    const out: BoardColumns = {};
    for (const [statusId, items] of Object.entries(columns)) {
      const shown = narrowing ? items.filter(isVisible) : [...items];
      if (sort !== "manual") {
        const dir = sort === "newest" ? -1 : 1;
        shown.sort(
          (a, b) =>
            dir *
            (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
        );
      }
      out[statusId] = shown;
    }
    return out;
  }, [columns, narrowing, isVisible, sort]);
  const visibleTasks = useMemo(
    () => Object.values(visibleColumns).flat(),
    [visibleColumns],
  );

  // While dragging, the board hands back its (narrowed) columns. Put the
  // hidden tasks back in so nothing is lost.
  function handleVisibleColumnsChange(next: BoardColumns) {
    if (!narrowing) {
      setColumns(next);
      return;
    }
    setColumns((prev) => {
      const merged: BoardColumns = {};
      for (const status of statuses) {
        const hidden = (prev[status.id] ?? []).filter((t) => !isVisible(t));
        merged[status.id] = [...(next[status.id] ?? []), ...hidden];
      }
      return merged;
    });
  }

  function changeFilter(next: TaskFilter) {
    setFilter(next);
    replaceQuery(router, (params) => writeFilter(params, next));
  }

  function changeBoard(next: BoardSelection) {
    setSelectedBoard(next);
    replaceQuery(router, (params) => params.set("board", next));
  }

  function changeSort(next: string) {
    const value = parseSort(next);
    setSort(value);
    // Back to manual: show the real drag order again.
    if (value === "manual") setColumns((prev) => byRank(prev));
    replaceQuery(router, (params) => {
      if (value === "manual") params.delete("sort");
      else params.set("sort", value);
    });
  }

  function closeTask() {
    setSelectedTaskId(null);
    if (new URLSearchParams(window.location.search).has("task")) {
      replaceQuery(router, (params) => params.delete("task"));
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
    let before = beforeTaskId;
    let after = afterTaskId;
    if (sort !== "manual") {
      // The column is shown by date, so the neighbours on screen say nothing
      // about the drag order. Put the card at the top of the column instead.
      const first = [...(columns[statusId] ?? [])]
        .filter((t) => t.id !== taskId)
        .sort((a, b) => a.rank - b.rank)[0];
      before = null;
      after = first?.id ?? null;
    }
    const result = await moveTaskAction({
      slug,
      taskId,
      statusId,
      beforeTaskId: before,
      afterTaskId: after,
    });
    if (!result.ok) {
      setColumns(snapshot);
      toast.error(result.error);
      return;
    }
    // Sorting by rank also slots the moved task back among any tasks the
    // board or filter is hiding.
    setColumns((prev) =>
      byRank({
        ...prev,
        [statusId]: (prev[statusId] ?? []).map((task) =>
          task.id === taskId ? { ...task, rank: result.data.rank } : task,
        ),
      }),
    );
  }

  function handleTaskCreated(task: TaskCardData) {
    // New tasks go to the top of their column (the server ranks them first).
    setColumns((prev) => {
      const existing = prev[task.statusId] ?? [];
      if (existing.some((item) => item.id === task.id)) return prev;
      return { ...prev, [task.statusId]: [task, ...existing] };
    });
    if (!isVisible(task)) {
      const otherBoard = boardId !== "all" && task.boardId !== boardId;
      toast.info(
        otherBoard
          ? "The new task is on another board."
          : "The new task is hidden by your filters.",
        {
          action: otherBoard
            ? { label: "Show it", onClick: () => changeBoard(task.boardId) }
            : {
                label: "Clear filters",
                onClick: () => changeFilter({ types: [], assignees: [] }),
              },
        },
      );
    }
  }

  function handleTaskUpdated(patch: Partial<TaskCardData> & { id: string }) {
    setColumns((prev) => {
      const flat = Object.values(prev)
        .flat()
        .map((item) => (item.id === patch.id ? { ...item, ...patch } : item));
      // Re-bucket tasks that changed status, keeping drag order.
      const regrouped: BoardColumns = {};
      for (const status of statuses) regrouped[status.id] = [];
      for (const task of flat) {
        (regrouped[task.statusId] ??= []).push(task);
      }
      return byRank(regrouped);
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
    replaceQuery(router, (params) => params.set("view", value));
  }

  // New tasks land on the board being viewed ("All": the first board).
  const createBoardId = boardId === "all" ? (boards[0]?.id ?? null) : boardId;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <BoardTabs
        slug={slug}
        projectId={projectId}
        boards={boards}
        selected={boardId}
        counts={boardCounts}
        onSelect={changeBoard}
        isAdmin={isAdmin}
      />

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
        <Select value={sort} onValueChange={changeSort}>
          <SelectTrigger
            size="sm"
            className="w-auto gap-1.5"
            aria-label="Sort tasks"
          >
            <ArrowDownUpIcon className="size-3.5 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="manual">Manual order</SelectItem>
            <SelectItem value="newest">Newest first</SelectItem>
            <SelectItem value="oldest">Oldest first</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground tabular-nums">
          {filtering
            ? `${visibleTasks.length} of ${
                boardId === "all"
                  ? allTasks.length
                  : (boardCounts[boardId] ?? 0)
              }`
            : `${visibleTasks.length} task${visibleTasks.length === 1 ? "" : "s"}`}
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
            keepOrder={sort !== "manual"}
            onOpenTask={setSelectedTaskId}
            onUpdated={handleTaskUpdated}
          />
        )}
      </div>

      <TaskSheet
        slug={slug}
        taskId={selectedTaskId}
        statuses={statuses}
        boards={boards}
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
        boards={boards}
        defaultBoardId={createBoardId}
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
