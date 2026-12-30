"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  Link2Icon,
  Loader2Icon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/app/user-avatar";
import { RichTextEditor } from "@/components/editor/rich-text-editor";
import { DatePicker } from "@/components/ui-ext/date-picker";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDateTime } from "@/lib/format";
import { uploadImageFile } from "@/lib/upload";
import type { RichTextDoc } from "@/lib/richtext";
import {
  createTaskLinkAction,
  deleteTaskAction,
  deleteTaskLinkAction,
  getTaskDetailAction,
  searchTasksAction,
  updateTaskAction,
} from "@/server/actions/tasks";
import type { Status, TaskType } from "@/server/db/schema";
import type { TaskDetail } from "@/server/services/tasks";
import type { BoardMember } from "@/components/board/board";
import { TaskComments } from "@/components/tasks/task-comments";
import { TaskAttachments } from "@/components/tasks/task-attachments";
import type { BoardOption } from "@/components/tasks/board-tabs";

const NONE = "__none__";

const LINK_LABELS: Record<string, string> = {
  related: "Related",
  blocks: "Blocks",
  duplicates: "Duplicates",
  blocked_by: "Blocked by",
  duplicated_by: "Duplicated by",
};

export function TaskSheet({
  slug,
  taskId,
  statuses,
  boards = [],
  members,
  taskTypes,
  currentUserId,
  isAdmin,
  onClose,
  onUpdated,
  onDeleted,
}: {
  slug: string;
  taskId: string | null;
  statuses: Status[];
  /** The project's boards; a picker is shown when there is more than one. */
  boards?: BoardOption[];
  members: BoardMember[];
  taskTypes: TaskType[];
  currentUserId: string;
  isAdmin: boolean;
  onClose: () => void;
  onUpdated: (patch: {
    id: string;
    title?: string;
    statusId?: string;
    boardId?: string;
    rank?: number;
    deadline?: Date | null;
    taskType?: { id: string; name: string; color: string } | null;
    assignee?: { id: string; name: string; image: string | null } | null;
  }) => void;
  onDeleted: (taskId: string) => void;
}) {
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState<RichTextDoc | null>(null);
  const [linkSearch, setLinkSearch] = useState("");
  const [linkResults, setLinkResults] = useState<
    { id: string; title: string }[]
  >([]);
  const [linkType, setLinkType] = useState<"related" | "blocks" | "duplicates">(
    "related",
  );
  const [addingLink, setAddingLink] = useState(false);

  const descriptionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The description edit that is waiting for its debounce, if any. Flushed
  // when the panel closes so a quick close never drops the last few words.
  const pendingDescription = useRef<{
    taskId: string;
    doc: RichTextDoc;
  } | null>(null);
  const open = taskId !== null;

  // Load the task whenever the selection changes. Nothing is derived from a
  // synchronous setState here — `loaded` below tells us whether the detail on
  // screen belongs to the currently selected task.
  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    getTaskDetailAction({ slug, taskId }).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setDetail(result.data);
      setTitle(result.data.task.title);
      setDescription(result.data.task.description ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, taskId]);

  const loaded = detail !== null && detail.task.id === taskId;

  const reloadLinks = useCallback(async () => {
    if (!taskId) return;
    const result = await getTaskDetailAction({ slug, taskId });
    if (result.ok) setDetail(result.data);
  }, [slug, taskId]);

  async function saveTitle() {
    if (!detail || title.trim() === detail.task.title || title.trim() === "") {
      return;
    }
    const result = await updateTaskAction({
      slug,
      taskId: detail.task.id,
      title: title.trim(),
    });
    if (!result.ok) {
      toast.error(result.error);
      setTitle(detail.task.title);
      return;
    }
    setDetail({ ...detail, task: result.data });
    onUpdated({ id: result.data.id, title: result.data.title });
  }

  function handleDescriptionChange(doc: RichTextDoc) {
    setDescription(doc);
    if (!detail) return;
    pendingDescription.current = { taskId: detail.task.id, doc };
    if (descriptionTimer.current) clearTimeout(descriptionTimer.current);
    descriptionTimer.current = setTimeout(() => {
      void flushDescription();
    }, 800);
  }

  const flushDescription = useCallback(async () => {
    if (descriptionTimer.current) clearTimeout(descriptionTimer.current);
    descriptionTimer.current = null;
    const pending = pendingDescription.current;
    if (!pending) return;
    pendingDescription.current = null;
    const result = await updateTaskAction({
      slug,
      taskId: pending.taskId,
      description: pending.doc,
    });
    if (!result.ok) toast.error(result.error);
  }, [slug]);

  // Warn before leaving the page while an edit is still on its way.
  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (pendingDescription.current) {
        void flushDescription();
        event.preventDefault();
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [flushDescription]);

  // Closing the panel unmounts the fields before their blur handlers run, so
  // save anything still pending here instead.
  function handleClose() {
    void flushDescription();
    void saveTitle();
    onClose();
  }

  async function patchStatus(statusId: string) {
    if (!detail) return;
    const previous = detail;
    const status = statuses.find((item) => item.id === statusId) ?? null;
    setDetail({
      ...detail,
      task: { ...detail.task, statusId },
      status: status
        ? {
            id: status.id,
            name: status.name,
            color: status.color,
            category: status.category,
          }
        : detail.status,
    });
    onUpdated({ id: detail.task.id, statusId });

    const result = await updateTaskAction({
      slug,
      taskId: detail.task.id,
      statusId,
    });
    if (!result.ok) {
      setDetail(previous);
      onUpdated({ id: previous.task.id, statusId: previous.task.statusId });
      toast.error(result.error);
      return;
    }
    // A task moved to another status goes to the top of that column.
    onUpdated({ id: result.data.id, rank: result.data.rank });
  }

  async function patchBoard(boardId: string) {
    if (!detail || boardId === detail.task.boardId) return;
    const previous = detail;
    setDetail({ ...detail, task: { ...detail.task, boardId } });
    onUpdated({ id: detail.task.id, boardId });

    const result = await updateTaskAction({
      slug,
      taskId: detail.task.id,
      boardId,
    });
    if (!result.ok) {
      setDetail(previous);
      onUpdated({ id: previous.task.id, boardId: previous.task.boardId });
      toast.error(result.error);
      return;
    }
    const name = boards.find((item) => item.id === boardId)?.name;
    toast.success(name ? `Moved to ${name}` : "Moved");
  }

  async function patchAssignee(assigneeId: string | null) {
    if (!detail) return;
    const member = members.find((item) => item.userId === assigneeId) ?? null;
    const previous = detail;
    setDetail({
      ...detail,
      task: { ...detail.task, assigneeId },
      assignee: member
        ? {
            id: member.userId,
            name: member.name,
            email: "",
            image: member.image,
          }
        : null,
    });
    onUpdated({
      id: detail.task.id,
      assignee: member
        ? { id: member.userId, name: member.name, image: member.image }
        : null,
    });

    const result = await updateTaskAction({
      slug,
      taskId: detail.task.id,
      assigneeId,
    });
    if (!result.ok) {
      setDetail(previous);
      toast.error(result.error);
    }
  }

  async function patchTaskType(taskTypeId: string | null) {
    if (!detail) return;
    const type = taskTypes.find((item) => item.id === taskTypeId) ?? null;
    const previous = detail;
    setDetail({
      ...detail,
      task: { ...detail.task, taskTypeId },
      taskType: type
        ? { id: type.id, name: type.name, color: type.color }
        : null,
    });
    onUpdated({
      id: detail.task.id,
      taskType: type
        ? { id: type.id, name: type.name, color: type.color }
        : null,
    });

    const result = await updateTaskAction({
      slug,
      taskId: detail.task.id,
      taskTypeId,
    });
    if (!result.ok) {
      setDetail(previous);
      toast.error(result.error);
    }
  }

  async function patchDeadline(deadline: Date | null) {
    if (!detail) return;
    const previous = detail;
    setDetail({ ...detail, task: { ...detail.task, deadline } });
    onUpdated({ id: detail.task.id, deadline });

    const result = await updateTaskAction({
      slug,
      taskId: detail.task.id,
      deadline: deadline ? deadline.toISOString() : null,
    });
    if (!result.ok) {
      setDetail(previous);
      toast.error(result.error);
    }
  }

  async function handleSearchTasks(term: string) {
    if (!taskId) return;
    setLinkSearch(term);
    const result = await searchTasksAction({
      slug,
      term,
      excludeTaskId: taskId,
    });
    if (result.ok) setLinkResults(result.data);
  }

  async function handleAddLink(targetTaskId: string) {
    if (!taskId) return;
    setAddingLink(true);
    const result = await createTaskLinkAction({
      slug,
      sourceTaskId: taskId,
      targetTaskId,
      linkType,
    });
    setAddingLink(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setLinkSearch("");
    setLinkResults([]);
    await reloadLinks();
    toast.success("Linked");
  }

  async function handleDeleteLink(linkId: string) {
    const result = await deleteTaskLinkAction({ slug, linkId });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    await reloadLinks();
  }

  async function handleUpload(file: File): Promise<string | null> {
    if (!detail) return null;
    const url = await uploadImageFile(slug, file, detail.task.id);
    if (url) await reloadLinks();
    return url;
  }

  async function handleDelete() {
    if (!detail) return;
    // Nothing left to save on a task that is going away.
    if (descriptionTimer.current) clearTimeout(descriptionTimer.current);
    pendingDescription.current = null;
    const result = await deleteTaskAction({ slug, taskId: detail.task.id });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onDeleted(detail.task.id);
    onClose();
    toast.success("Task deleted");
  }

  return (
    <Sheet open={open} onOpenChange={(next) => !next && handleClose()}>
      <SheetContent
        side="right"
        // Full width on phones; roomier on larger screens. The data-side
        // variants are needed to override the sheet's own defaults.
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-[side=right]:md:w-[min(48rem,85vw)] data-[side=right]:md:max-w-3xl data-[side=right]:xl:w-[min(64rem,70vw)] data-[side=right]:xl:max-w-5xl"
      >
        {!loaded ? (
          <div className="flex h-full items-center justify-center">
            <Loader2Icon className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : detail ? (
          <div className="thin-scrollbar flex h-full flex-col overflow-y-auto">
            <SheetHeader className="gap-3 border-b border-border/60 p-4 pr-12">
              <SheetTitle className="sr-only">Task details</SheetTitle>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onBlur={saveTitle}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                className="h-9 border-transparent bg-transparent px-0 text-base font-semibold shadow-none focus-visible:border-input focus-visible:px-2"
                maxLength={200}
              />
              <div className="flex flex-wrap items-center gap-2">
                {boards.length > 1 ? (
                  <Select
                    value={detail.task.boardId}
                    onValueChange={patchBoard}
                  >
                    <SelectTrigger size="sm" aria-label="Board">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {boards.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
                <Select
                  value={detail.task.statusId}
                  onValueChange={patchStatus}
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statuses.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        <span
                          className="size-2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={detail.task.taskTypeId ?? NONE}
                  onValueChange={(value) =>
                    patchTaskType(value === NONE ? null : value)
                  }
                >
                  <SelectTrigger size="sm">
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

                <Select
                  value={detail.task.assigneeId ?? NONE}
                  onValueChange={(value) =>
                    patchAssignee(value === NONE ? null : value)
                  }
                >
                  <SelectTrigger size="sm">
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

                <DatePicker
                  value={detail.task.deadline}
                  onChange={patchDeadline}
                />
              </div>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>Created by</span>
                <UserAvatar
                  userId={detail.creator.id}
                  name={detail.creator.name}
                  image={detail.creator.image}
                  className="size-4"
                  fallbackClassName="text-[8px]"
                />
                <span className="font-medium text-foreground">
                  {detail.creator.id === currentUserId
                    ? "you"
                    : detail.creator.name}
                </span>
                <span aria-hidden>·</span>
                <time dateTime={new Date(detail.task.createdAt).toISOString()}>
                  {formatDateTime(detail.task.createdAt)}
                </time>
              </p>
            </SheetHeader>

            <div className="flex flex-col gap-6 p-4">
              <section className="flex flex-col gap-2">
                <Label className="text-muted-foreground">Description</Label>
                <RichTextEditor
                  value={description}
                  onChange={handleDescriptionChange}
                  onUploadImage={handleUpload}
                />
              </section>

              <Separator />

              <TaskAttachments
                slug={slug}
                taskId={detail.task.id}
                attachments={detail.attachments}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                onChanged={reloadLinks}
              />

              <Separator />

              <TaskComments
                key={detail.task.id}
                slug={slug}
                taskId={detail.task.id}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                onAttachmentsChanged={() => void reloadLinks()}
              />

              <Separator />

              <section className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Link2Icon className="size-4 text-muted-foreground" />
                  <Label className="text-muted-foreground">Linked tasks</Label>
                </div>

                <ul className="flex flex-col gap-1.5">
                  {detail.links.length === 0 ? (
                    <li className="text-sm text-muted-foreground">
                      No linked tasks.
                    </li>
                  ) : null}
                  {detail.links.map((link) => (
                    <li
                      key={link.id}
                      className="group flex items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5 text-sm"
                    >
                      <Badge
                        variant="secondary"
                        className="shrink-0 gap-1 text-[11px] font-normal"
                      >
                        {link.linkType === "blocks" &&
                        link.direction === "incoming" ? (
                          <ArrowDownRightIcon className="size-3" />
                        ) : (
                          <ArrowUpRightIcon className="size-3" />
                        )}
                        {
                          LINK_LABELS[
                            link.linkType === "blocks" &&
                            link.direction === "incoming"
                              ? "blocked_by"
                              : link.linkType
                          ]
                        }
                      </Badge>
                      <span className="truncate">{link.task.title}</span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="ml-auto opacity-0 group-hover:opacity-100"
                        aria-label="Remove link"
                        onClick={() => handleDeleteLink(link.id)}
                      >
                        <XIcon />
                      </Button>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-col gap-2">
                  <div className="flex gap-2">
                    <Select
                      value={linkType}
                      onValueChange={(value) =>
                        setLinkType(
                          value as "related" | "blocks" | "duplicates",
                        )
                      }
                    >
                      <SelectTrigger size="sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="related">Related to</SelectItem>
                        <SelectItem value="blocks">Blocks</SelectItem>
                        <SelectItem value="duplicates">Duplicates</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      value={linkSearch}
                      onChange={(event) =>
                        void handleSearchTasks(event.target.value)
                      }
                      placeholder="Search tasks to link…"
                    />
                  </div>

                  {linkResults.length > 0 ? (
                    <ul className="flex flex-col overflow-hidden rounded-lg border border-border">
                      {linkResults.map((result) => (
                        <li key={result.id}>
                          <button
                            type="button"
                            disabled={addingLink}
                            onClick={() => void handleAddLink(result.id)}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                          >
                            <PlusIcon className="size-3.5 text-muted-foreground" />
                            <span className="truncate">{result.title}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>

              <Separator />

              <section className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  {detail.assignee ? (
                    <>
                      <UserAvatar
                        userId={detail.assignee.id}
                        name={detail.assignee.name}
                        image={detail.assignee.image}
                        className="size-5"
                        fallbackClassName="text-[9px]"
                      />
                      Assigned to {detail.assignee.name}
                    </>
                  ) : (
                    "Unassigned"
                  )}
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" size="sm">
                      <Trash2Icon />
                      Delete task
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this task?</AlertDialogTitle>
                      <AlertDialogDescription>
                        The task will be removed from the board. This cannot be
                        undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={handleDelete}>
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </section>
            </div>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Task not found.
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
