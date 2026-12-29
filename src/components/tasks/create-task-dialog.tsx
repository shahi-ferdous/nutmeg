"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { toast } from "sonner";
import { DatePicker } from "@/components/ui-ext/date-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { isEmptyDoc, type RichTextDoc } from "@/lib/richtext";
import { cn } from "@/lib/utils";
import { uploadImageFile } from "@/lib/upload";
import { createTaskAction } from "@/server/actions/tasks";
import type { Status, TaskType } from "@/server/db/schema";
import type { TaskCardData } from "@/server/services/tasks";
import type { BoardMember } from "@/components/board/board";

const NONE = "__none__";

// The editor (Tiptap) is heavy and most tasks are created without a
// description, so it is only fetched when someone expands the field.
const RichTextEditor = dynamic(
  () =>
    import("@/components/editor/rich-text-editor").then(
      (mod) => mod.RichTextEditor,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-32 animate-pulse rounded-lg bg-muted" aria-hidden />
    ),
  },
);

type CreateTaskProps = {
  slug: string;
  statuses: Status[];
  members: BoardMember[];
  taskTypes: TaskType[];
  onOpenChange: (open: boolean) => void;
  onCreated: (task: TaskCardData) => void;
};

/**
 * The dialog is open whenever a status id is set. The form inside is keyed by
 * that id, so it remounts with fresh state each time rather than syncing props
 * into state through an effect.
 */
export function CreateTaskDialog({
  statusId,
  ...props
}: CreateTaskProps & { statusId: string | null }) {
  const open = statusId !== null;

  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open ? (
          <CreateTaskForm
            key={statusId}
            defaultStatusId={statusId}
            {...props}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CreateTaskForm({
  slug,
  statuses,
  members,
  taskTypes,
  defaultStatusId,
  onOpenChange,
  onCreated,
}: CreateTaskProps & { defaultStatusId: string }) {
  const [title, setTitle] = useState("");
  const [selectedStatus, setSelectedStatus] = useState(defaultStatusId);
  const [taskTypeId, setTaskTypeId] = useState(NONE);
  const [assigneeId, setAssigneeId] = useState(NONE);
  const [deadline, setDeadline] = useState<Date | null>(null);
  const [showDescription, setShowDescription] = useState(false);
  const [description, setDescription] = useState<RichTextDoc | null>(null);
  const [pending, setPending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const status =
    statuses.find((item) => item.id === selectedStatus) ?? statuses[0];

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !status) return;
    setPending(true);

    const result = await createTaskAction({
      slug,
      projectId: status.projectId,
      statusId: status.id,
      title,
      taskTypeId: taskTypeId === NONE ? null : taskTypeId,
      assigneeId: assigneeId === NONE ? null : assigneeId,
      deadline: deadline ? deadline.toISOString() : null,
      // Left out entirely when blank: expanding the field and typing nothing
      // is the same as never opening it.
      description: description && !isEmptyDoc(description) ? description : null,
    });

    if (!result.ok) {
      setPending(false);
      toast.error(result.error);
      return;
    }

    const created = result.data;
    const member = members.find((item) => item.userId === assigneeId);
    const type = taskTypes.find((item) => item.id === taskTypeId);

    onCreated({
      id: created.id,
      title: created.title,
      projectId: created.projectId,
      statusId: created.statusId,
      deadline: created.deadline,
      rank: created.rank,
      taskType: type
        ? { id: type.id, name: type.name, color: type.color }
        : null,
      assignee: member
        ? { id: member.userId, name: member.name, image: member.image }
        : null,
      linkCount: 0,
    });

    setPending(false);
    onOpenChange(false);
    toast.success("Task created");
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit}>
      <DialogHeader>
        <DialogTitle>New task</DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-4 py-6">
        <div className="flex flex-col gap-2">
          <Label htmlFor="task-title">Title</Label>
          <Input
            id="task-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What needs to be done?"
            required
            maxLength={200}
            autoFocus
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label>Status</Label>
            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statuses.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2">
            <Label>Type</Label>
            <Select value={taskTypeId} onValueChange={setTaskTypeId}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No type</SelectItem>
                {taskTypes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2">
            <Label>Assignee</Label>
            <Select value={assigneeId} onValueChange={setAssigneeId}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Unassigned</SelectItem>
                {members.map((item) => (
                  <SelectItem key={item.userId} value={item.userId}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2">
            <Label>Deadline</Label>
            <DatePicker value={deadline} onChange={setDeadline} />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowDescription((open) => !open)}
            aria-expanded={showDescription}
            className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronRightIcon
              className={cn(
                "size-4 transition-transform",
                showDescription && "rotate-90",
              )}
            />
            {showDescription ? "Description" : "Add description"}
            {!showDescription ? (
              <span className="text-xs text-muted-foreground/70">
                (optional)
              </span>
            ) : null}
          </button>
          {showDescription ? (
            <RichTextEditor
              value={description}
              onChange={setDescription}
              onUploadImage={(file) => uploadImageFile(slug, file, null)}
              onSubmit={() => formRef.current?.requestSubmit()}
              placeholder="Steps to reproduce, context, links… paste screenshots right in."
            />
          ) : null}
        </div>
      </div>

      <DialogFooter>
        <Button type="submit" disabled={pending || title.trim().length < 1}>
          {pending ? "Creating…" : "Create task"}
        </Button>
      </DialogFooter>
    </form>
  );
}
