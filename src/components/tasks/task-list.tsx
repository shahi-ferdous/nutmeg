"use client";

import { useMemo } from "react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UserAvatar } from "@/components/app/user-avatar";
import type { TaskSelection } from "@/components/board/task-card";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui-ext/date-picker";
import { deadlineTone, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { updateTaskAction } from "@/server/actions/tasks";
import type { Status } from "@/server/db/schema";
import type { TaskCardData } from "@/server/services/tasks";
import type { BoardMember } from "@/components/board/board";

const NONE = "__none__";

export function TaskList({
  slug,
  statuses,
  tasks,
  members,
  keepOrder = false,
  onOpenTask,
  onUpdated,
  selection,
  onSelectAll,
}: {
  slug: string;
  statuses: Status[];
  tasks: TaskCardData[];
  members: BoardMember[];
  /** Within a status, keep the order given (e.g. sorted by date) instead of rank. */
  keepOrder?: boolean;
  onOpenTask: (taskId: string) => void;
  onUpdated: (patch: Partial<TaskCardData> & { id: string }) => void;
  /** Set while picking tasks for a bulk action: adds a checkbox column. */
  selection?: TaskSelection;
  /** Tick (true) or clear (false) every task in the list. */
  onSelectAll?: (checked: boolean) => void;
}) {
  const selecting = selection !== undefined;
  const tickedCount = selecting
    ? tasks.filter((task) => selection.selected.has(task.id)).length
    : 0;
  const statusOrder = useMemo(
    () => new Map(statuses.map((status, index) => [status.id, index])),
    [statuses],
  );

  const ordered = useMemo(
    () =>
      [...tasks].sort((a, b) => {
        const orderDiff =
          (statusOrder.get(a.statusId) ?? 0) -
          (statusOrder.get(b.statusId) ?? 0);
        if (orderDiff !== 0) return orderDiff;
        return keepOrder ? 0 : a.rank - b.rank;
      }),
    [tasks, statusOrder, keepOrder],
  );

  async function patchStatus(task: TaskCardData, statusId: string) {
    const previous = task.statusId;
    onUpdated({ id: task.id, statusId });
    const result = await updateTaskAction({ slug, taskId: task.id, statusId });
    if (!result.ok) {
      onUpdated({ id: task.id, statusId: previous });
      toast.error(result.error);
      return;
    }
    // A task moved to another status goes to the top of that column.
    onUpdated({ id: task.id, rank: result.data.rank });
  }

  async function patchAssignee(task: TaskCardData, assigneeId: string | null) {
    const previous = task.assignee;
    const member = members.find((item) => item.userId === assigneeId) ?? null;
    onUpdated({
      id: task.id,
      assignee: member
        ? { id: member.userId, name: member.name, image: member.image }
        : null,
    });
    const result = await updateTaskAction({
      slug,
      taskId: task.id,
      assigneeId,
    });
    if (!result.ok) {
      onUpdated({ id: task.id, assignee: previous });
      toast.error(result.error);
    }
  }

  async function patchDeadline(task: TaskCardData, deadline: Date | null) {
    const previous = task.deadline;
    onUpdated({ id: task.id, deadline });
    const result = await updateTaskAction({
      slug,
      taskId: task.id,
      deadline: deadline ? deadline.toISOString() : null,
    });
    if (!result.ok) {
      onUpdated({ id: task.id, deadline: previous });
      toast.error(result.error);
    }
  }

  return (
    <div className="thin-scrollbar h-full overflow-auto">
      <Table>
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow>
            {selecting ? (
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all tasks"
                  checked={
                    tickedCount === 0
                      ? false
                      : tickedCount === tasks.length
                        ? true
                        : "indeterminate"
                  }
                  onCheckedChange={(value) => onSelectAll?.(value === true)}
                />
              </TableHead>
            ) : null}
            <TableHead className="min-w-64">Task</TableHead>
            <TableHead className="w-40">Status</TableHead>
            <TableHead className="w-44">Assignee</TableHead>
            <TableHead className="w-40">Type</TableHead>
            <TableHead className="w-40">Deadline</TableHead>
            <TableHead className="w-44">Created by</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ordered.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={selecting ? 7 : 6}
                className="h-24 text-center text-muted-foreground"
              >
                No tasks yet.
              </TableCell>
            </TableRow>
          ) : null}
          {ordered.map((task) => {
            const tone = deadlineTone(task.deadline);
            return (
              <TableRow
                key={task.id}
                className="group"
                data-state={
                  selection?.selected.has(task.id) ? "selected" : undefined
                }
              >
                {selecting ? (
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${task.title}`}
                      checked={selection.selected.has(task.id)}
                      onCheckedChange={() => selection.toggle(task.id)}
                    />
                  </TableCell>
                ) : null}
                <TableCell>
                  <button
                    type="button"
                    onClick={() =>
                      selecting
                        ? selection.toggle(task.id)
                        : onOpenTask(task.id)
                    }
                    className="line-clamp-1 text-left font-medium hover:underline"
                  >
                    {task.title}
                  </button>
                </TableCell>
                <TableCell>
                  <Select
                    value={task.statusId}
                    onValueChange={(value) => void patchStatus(task, value)}
                  >
                    <SelectTrigger size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {statuses.map((status) => (
                        <SelectItem key={status.id} value={status.id}>
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: status.color }}
                          />
                          {status.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Select
                    value={task.assignee?.id ?? NONE}
                    onValueChange={(value) =>
                      void patchAssignee(task, value === NONE ? null : value)
                    }
                  >
                    <SelectTrigger size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Unassigned</SelectItem>
                      {members.map((member) => (
                        <SelectItem key={member.userId} value={member.userId}>
                          {member.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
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
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  <DatePicker
                    value={task.deadline}
                    onChange={(date) => void patchDeadline(task, date)}
                    className={cn(
                      tone === "overdue" && "[&_button]:text-destructive",
                      tone === "today" && "[&_button]:text-brand",
                    )}
                  />
                </TableCell>
                <TableCell>
                  <div
                    className="flex min-w-0 items-center gap-2"
                    title={`Created ${formatDateTime(task.createdAt)}`}
                  >
                    <UserAvatar
                      userId={task.creator.id}
                      name={task.creator.name}
                      image={task.creator.image}
                      className="size-5"
                      fallbackClassName="text-[9px]"
                    />
                    <span className="truncate text-sm text-muted-foreground">
                      {task.creator.name}
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
