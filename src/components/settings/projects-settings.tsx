"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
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
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  createStatusAction,
  deleteProjectAction,
  deleteStatusAction,
  reorderStatusesAction,
  updateStatusAction,
} from "@/server/actions/projects";
import type { StatusCategory } from "@/server/db/schema";

export type ProjectSettings = {
  id: string;
  name: string;
  description: string | null;
  openTaskCount: number;
};

export type StatusSettings = {
  id: string;
  projectId: string;
  name: string;
  color: string;
  category: StatusCategory;
  sortOrder: number;
};

const CATEGORY_LABELS: Record<StatusCategory, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

export function ProjectsSettings({
  slug,
  projects: initialProjects,
  statuses: initialStatuses,
}: {
  slug: string;
  projects: ProjectSettings[];
  statuses: StatusSettings[];
}) {
  const router = useRouter();
  const [statuses, setStatuses] = useState(initialStatuses);

  function statusesFor(projectId: string) {
    return statuses
      .filter((status) => status.projectId === projectId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async function addStatus(projectId: string, form: HTMLFormElement) {
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    if (!name) return;

    const result = await createStatusAction({
      slug,
      projectId,
      name,
      color: String(data.get("color") ?? "#64748b"),
      category: String(data.get("category") ?? "todo") as StatusCategory,
    });

    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setStatuses((prev) => [...prev, result.data]);
    form.reset();
    toast.success("Status added");
    router.refresh();
  }

  async function saveStatusName(status: StatusSettings, name: string) {
    const trimmed = name.trim();
    if (!trimmed || trimmed === status.name) return;
    const result = await updateStatusAction({
      slug,
      statusId: status.id,
      name: trimmed,
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setStatuses((prev) =>
      prev.map((item) =>
        item.id === status.id ? { ...item, name: trimmed } : item,
      ),
    );
  }

  async function saveStatusCategory(
    status: StatusSettings,
    category: StatusCategory,
  ) {
    setStatuses((prev) =>
      prev.map((item) =>
        item.id === status.id ? { ...item, category } : item,
      ),
    );
    const result = await updateStatusAction({
      slug,
      statusId: status.id,
      category,
    });
    if (!result.ok) toast.error(result.error);
  }

  async function saveStatusColor(status: StatusSettings, color: string) {
    setStatuses((prev) =>
      prev.map((item) => (item.id === status.id ? { ...item, color } : item)),
    );
    const result = await updateStatusAction({
      slug,
      statusId: status.id,
      color,
    });
    if (!result.ok) toast.error(result.error);
  }

  async function removeStatus(status: StatusSettings) {
    const result = await deleteStatusAction({ slug, statusId: status.id });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setStatuses((prev) => prev.filter((item) => item.id !== status.id));
    toast.success(
      result.data.movedTasks > 0
        ? `Status removed — ${result.data.movedTasks} task(s) moved`
        : "Status removed",
    );
    router.refresh();
  }

  async function move(projectId: string, statusId: string, direction: -1 | 1) {
    const list = statusesFor(projectId);
    const index = list.findIndex((item) => item.id === statusId);
    const target = index + direction;
    if (index === -1 || target < 0 || target >= list.length) return;

    const reordered = [...list];
    [reordered[index], reordered[target]] = [
      reordered[target],
      reordered[index],
    ];
    const withOrder = reordered.map((item, position) => ({
      ...item,
      sortOrder: position,
    }));

    setStatuses((prev) => [
      ...prev.filter((item) => item.projectId !== projectId),
      ...withOrder,
    ]);

    const result = await reorderStatusesAction({
      slug,
      projectId,
      statusIds: withOrder.map((item) => item.id),
    });
    if (!result.ok) toast.error(result.error);
  }

  async function removeProject(projectId: string) {
    const result = await deleteProjectAction({ slug, projectId });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Project deleted");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {initialProjects.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No projects yet. Create one from the sidebar.
        </p>
      ) : null}

      {initialProjects.map((project) => (
        <section
          key={project.id}
          className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate font-medium">{project.name}</h2>
              <p className="text-xs text-muted-foreground">
                {project.openTaskCount} task
                {project.openTaskCount === 1 ? "" : "s"}
                {project.description ? ` · ${project.description}` : ""}
              </p>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm">
                  <Trash2Icon />
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete “{project.name}”?</AlertDialogTitle>
                  <AlertDialogDescription>
                    All tasks, statuses and links in this project will be
                    permanently deleted. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => void removeProject(project.id)}
                  >
                    Delete project
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground uppercase">
              Board columns
            </p>
            <ul className="flex flex-col gap-1.5">
              {statusesFor(project.id).map((status, index, list) => (
                <li key={status.id} className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={`${status.name} colour`}
                    value={status.color}
                    onChange={(event) =>
                      void saveStatusColor(status, event.target.value)
                    }
                    className="size-7 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
                  />
                  <Input
                    defaultValue={status.name}
                    onBlur={(event) =>
                      void saveStatusName(status, event.target.value)
                    }
                    className="h-8 max-w-52"
                    maxLength={40}
                  />
                  <Select
                    value={status.category}
                    onValueChange={(value) =>
                      void saveStatusCategory(status, value as StatusCategory)
                    }
                  >
                    <SelectTrigger size="sm" className="w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(CATEGORY_LABELS) as StatusCategory[]).map(
                        (category) => (
                          <SelectItem key={category} value={category}>
                            {CATEGORY_LABELS[category]}
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                  <div className="ml-auto flex items-center">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Move left"
                      disabled={index === 0}
                      onClick={() => void move(project.id, status.id, -1)}
                    >
                      <ArrowUpIcon className="-rotate-90" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Move right"
                      disabled={index === list.length - 1}
                      onClick={() => void move(project.id, status.id, 1)}
                    >
                      <ArrowDownIcon className="-rotate-90" />
                    </Button>
                    <ConfirmAction
                      title={`Delete the “${status.name}” status?`}
                      description="Its column disappears from the board. Any tasks in it are moved to another status of this project."
                      onConfirm={() => void removeStatus(status)}
                    >
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete ${status.name}`}
                      >
                        <Trash2Icon />
                      </Button>
                    </ConfirmAction>
                  </div>
                </li>
              ))}
            </ul>

            <form
              className="mt-1 flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void addStatus(project.id, event.currentTarget);
              }}
            >
              <input
                type="color"
                name="color"
                defaultValue="#64748b"
                aria-label="New status colour"
                className="size-7 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
              />
              <Input
                name="name"
                placeholder="New column name"
                className={cn("h-8 max-w-52")}
                maxLength={40}
                required
              />
              <Select name="category" defaultValue="todo">
                <SelectTrigger size="sm" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todo">To do</SelectItem>
                  <SelectItem value="in_progress">In progress</SelectItem>
                  <SelectItem value="done">Done</SelectItem>
                </SelectContent>
              </Select>
              <Button type="submit" variant="outline" size="sm">
                <PlusIcon />
                Add
              </Button>
            </form>
          </div>
        </section>
      ))}
    </div>
  );
}
