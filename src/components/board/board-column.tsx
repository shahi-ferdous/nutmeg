"use client";

import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaskCard, type TaskSelection } from "@/components/board/task-card";
import { cn } from "@/lib/utils";
import type { Status } from "@/server/db/schema";
import type { TaskCardData } from "@/server/services/tasks";

export function BoardColumn({
  status,
  tasks,
  onOpenTask,
  onAddTask,
  canManage,
  selection,
}: {
  status: Status;
  tasks: TaskCardData[];
  onOpenTask: (taskId: string) => void;
  onAddTask: (statusId: string) => void;
  canManage: boolean;
  selection?: TaskSelection;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: status.id,
    data: { type: "column", statusId: status.id },
  });

  return (
    <div className="flex max-h-full w-72 shrink-0 flex-col">
      <div className="flex items-center gap-2 px-1.5 pb-2">
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: status.color }}
        />
        <h2 className="truncate text-sm font-medium">{status.name}</h2>
        <span className="text-xs tabular-nums text-muted-foreground">
          {tasks.length}
        </span>
        {canManage ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            onClick={() => onAddTask(status.id)}
            aria-label={`Add task to ${status.name}`}
          >
            <PlusIcon />
          </Button>
        ) : null}
      </div>

      <div
        ref={setNodeRef}
        className={cn(
          "thin-scrollbar flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto rounded-xl p-1.5 transition-colors",
          isOver ? "bg-accent/60" : "bg-muted/40",
        )}
      >
        <SortableContext
          items={tasks.map((task) => task.id)}
          strategy={verticalListSortingStrategy}
        >
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onOpen={onOpenTask}
              selection={selection}
            />
          ))}
        </SortableContext>
        {tasks.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            Drop tasks here
          </p>
        ) : null}
      </div>
    </div>
  );
}
