"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarIcon, Link2Icon } from "lucide-react";
import { UserAvatar } from "@/components/app/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { deadlineTone, formatDeadline } from "@/lib/format";
import type { TaskCardData } from "@/server/services/tasks";

const TONE_CLASS: Record<string, string> = {
  overdue: "text-destructive",
  today: "text-brand",
  soon: "text-foreground",
  normal: "text-muted-foreground",
};

/** While picking tasks for a bulk action: which are ticked, and how to tick. */
export type TaskSelection = {
  selected: ReadonlySet<string>;
  toggle: (taskId: string) => void;
};

export function TaskCard({
  task,
  onOpen,
  dragging = false,
  selection,
}: {
  task: TaskCardData;
  onOpen?: (taskId: string) => void;
  dragging?: boolean;
  /** Set while selecting: a click ticks the card and dragging is off. */
  selection?: TaskSelection;
}) {
  const selecting = selection !== undefined;
  const checked = selection?.selected.has(task.id) ?? false;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    data: { statusId: task.statusId },
    disabled: selecting,
  });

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
      onClick={() =>
        selecting ? selection.toggle(task.id) : onOpen?.(task.id)
      }
      onKeyDown={
        selecting
          ? (event) => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                selection.toggle(task.id);
              }
            }
          : undefined
      }
      aria-pressed={selecting ? checked : undefined}
      className={cn(
        "group/card cursor-pointer rounded-lg bg-card p-3 text-sm ring-1 ring-foreground/10 transition-shadow",
        "hover:ring-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        (isDragging || dragging) && "opacity-40",
        checked && "bg-primary/5 ring-2 ring-primary hover:ring-primary",
      )}
    >
      <div className="flex items-start gap-2">
        {selecting ? (
          <Checkbox
            checked={checked}
            tabIndex={-1}
            aria-hidden
            className="pointer-events-none mt-0.5"
          />
        ) : null}
        <p className="line-clamp-3 min-w-0 flex-1 leading-snug font-medium">
          {task.title}
        </p>
      </div>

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
          <UserAvatar
            userId={task.assignee.id}
            name={task.assignee.name}
            image={task.assignee.image}
            className="size-5"
            fallbackClassName="text-[9px]"
          />
          <span className="truncate text-xs text-muted-foreground">
            {task.assignee.name}
          </span>
        </div>
      ) : null}
    </div>
  );
}
