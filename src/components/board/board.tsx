"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useCallback, useId, useState } from "react";
import { BoardColumn } from "@/components/board/board-column";
import { TaskCard, type TaskSelection } from "@/components/board/task-card";
import type { Status } from "@/server/db/schema";
import type { TaskCardData } from "@/server/services/tasks";

export type BoardColumns = Record<string, TaskCardData[]>;

export type BoardMember = {
  userId: string;
  name: string;
  image: string | null;
};

export function groupTasks(
  tasks: TaskCardData[],
  statuses: Status[],
): BoardColumns {
  const columns: BoardColumns = {};
  for (const status of statuses) columns[status.id] = [];
  for (const task of tasks) {
    (columns[task.statusId] ??= []).push(task);
  }
  for (const key of Object.keys(columns)) {
    columns[key].sort((a, b) => a.rank - b.rank);
  }
  return columns;
}

export function Board({
  statuses,
  columns,
  onColumnsChange,
  onMove,
  onOpenTask,
  onAddTask,
  onRevert,
  selection,
}: {
  statuses: Status[];
  columns: BoardColumns;
  onColumnsChange: (next: BoardColumns) => void;
  onMove: (
    taskId: string,
    statusId: string,
    beforeTaskId: string | null,
    afterTaskId: string | null,
  ) => void;
  onOpenTask: (taskId: string) => void;
  onAddTask: (statusId: string) => void;
  onRevert: () => void;
  /** Set while picking tasks for a bulk action. */
  selection?: TaskSelection;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  // dnd-kit numbers its accessibility ids with a global counter, which differs
  // between the server render and the browser. A stable id avoids the mismatch.
  const dndId = useId();

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // On a touchscreen a swipe has to scroll the board, so a card only lifts
    // after a short press-and-hold.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const activeTask = activeId
    ? (Object.values(columns)
        .flat()
        .find((task) => task.id === activeId) ?? null)
    : null;

  const findColumnId = useCallback(
    (id: string): string | null => {
      if (columns[id]) return id;
      for (const [statusId, items] of Object.entries(columns)) {
        if (items.some((task) => task.id === id)) return statusId;
      }
      return null;
    },
    [columns],
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;

    const activeTaskId = String(active.id);
    const overId = String(over.id);

    const fromColumn = findColumnId(activeTaskId);
    const toColumn = columns[overId] ? overId : findColumnId(overId);
    if (!fromColumn || !toColumn) return;

    if (fromColumn === toColumn) {
      const items = columns[fromColumn];
      const oldIndex = items.findIndex((item) => item.id === activeTaskId);
      const newIndex = items.findIndex((item) => item.id === overId);
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
      onColumnsChange({
        ...columns,
        [fromColumn]: arrayMove(items, oldIndex, newIndex),
      });
      return;
    }

    const fromItems = columns[fromColumn];
    const toItems = columns[toColumn];
    const moving = fromItems.find((item) => item.id === activeTaskId);
    if (!moving) return;

    const overIndex = toItems.findIndex((item) => item.id === overId);
    const insertAt = overIndex >= 0 ? overIndex : toItems.length;
    const nextTarget = [...toItems];
    nextTarget.splice(insertAt, 0, { ...moving, statusId: toColumn });

    onColumnsChange({
      ...columns,
      [fromColumn]: fromItems.filter((item) => item.id !== activeTaskId),
      [toColumn]: nextTarget,
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveId(null);

    if (!over) {
      onRevert();
      return;
    }

    const taskId = String(active.id);
    const columnId = findColumnId(taskId);
    if (!columnId) return;

    const items = columns[columnId];
    const index = items.findIndex((item) => item.id === taskId);
    if (index === -1) return;

    onMove(
      taskId,
      columnId,
      items[index - 1]?.id ?? null,
      items[index + 1]?.id ?? null,
    );
  }

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={onRevert}
    >
      <div className="thin-scrollbar flex h-full gap-4 overflow-x-auto p-4">
        {statuses.map((status) => (
          <BoardColumn
            key={status.id}
            status={status}
            tasks={columns[status.id] ?? []}
            onOpenTask={onOpenTask}
            onAddTask={onAddTask}
            canManage
            selection={selection}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={null}>
        {activeTask ? (
          <div className="w-72 rotate-2">
            <TaskCard task={activeTask} dragging />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
