"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarIcon, Link2Icon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { deadlineTone, formatDeadline, initialsOf } from "@/lib/format";
import type { TaskCardData } from "@/server/services/tasks";

const TONE_CLASS: Record<string, string> = {
  overdue: "text-destructive",
  today: "text-brand",
  soon: "text-foreground",
  normal: "text-muted-foreground",
};

export function TaskCard({
  task,
  onOpen,
  dragging = false,
}: {
  task: TaskCardData;
  onOpen?: (taskId: string) => void;
  dragging?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, data: { statusId: task.statusId } });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const tone = deadlineTone(task.deadline);

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => onOpen?.(task.id)}
      className={cn(
        "group/card cursor-pointer rounded-lg bg-card p-3 text-sm ring-1 ring-foreground/10 transition-shadow",
        "hover:ring-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        (isDragging || dragging) && "opacity-40",
      )}
    >
      <p className="line-clamp-3 leading-snug font-medium">{task.title}</p>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {task.taskType ? (
          <Badge
            variant="secondary"
            className="gap-1 text-[11px] font-normal"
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
              "inline-flex items-center gap-1 text-[11px]",
              TONE_CLASS[tone],
            )}
          >
            <CalendarIcon className="size-3" />
            {formatDeadline(task.deadline)}
          </span>
        ) : null}

        {task.linkCount > 0 ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Link2Icon className="size-3" />
            {task.linkCount}
          </span>
        ) : null}
      </div>

      {task.assignee ? (
        <div className="mt-2.5 flex items-center gap-2">
          <Avatar className="size-5">
            {task.assignee.image ? (
              <AvatarImage src={task.assignee.image} alt="" />
            ) : null}
            <AvatarFallback className="text-[10px]">
              {initialsOf(task.assignee.name)}
            </AvatarFallback>
          </Avatar>
          <span className="truncate text-xs text-muted-foreground">
            {task.assignee.name}
          </span>
        </div>
      ) : null}
    </div>
  );
}
