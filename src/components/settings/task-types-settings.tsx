"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createTaskTypeAction,
  deleteTaskTypeAction,
  updateTaskTypeAction,
} from "@/server/actions/task-types";

export type TaskTypeSettings = {
  id: string;
  name: string;
  color: string;
};

export function TaskTypesSettings({
  slug,
  taskTypes: initial,
}: {
  slug: string;
  taskTypes: TaskTypeSettings[];
}) {
  const router = useRouter();
  const [taskTypes, setTaskTypes] = useState(initial);

  async function add(form: HTMLFormElement) {
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    if (!name) return;

    const result = await createTaskTypeAction({
      slug,
      name,
      color: String(data.get("color") ?? "#64748b"),
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setTaskTypes((prev) => [...prev, result.data]);
    form.reset();
    toast.success("Task type added");
    router.refresh();
  }

  async function saveName(type: TaskTypeSettings, name: string) {
    const trimmed = name.trim();
    if (!trimmed || trimmed === type.name) return;
    setTaskTypes((prev) =>
      prev.map((item) =>
        item.id === type.id ? { ...item, name: trimmed } : item,
      ),
    );
    const result = await updateTaskTypeAction({
      slug,
      taskTypeId: type.id,
      name: trimmed,
      color: type.color,
    });
    if (!result.ok) toast.error(result.error);
  }

  async function saveColor(type: TaskTypeSettings, color: string) {
    setTaskTypes((prev) =>
      prev.map((item) => (item.id === type.id ? { ...item, color } : item)),
    );
    const result = await updateTaskTypeAction({
      slug,
      taskTypeId: type.id,
      name: type.name,
      color,
    });
    if (!result.ok) toast.error(result.error);
  }

  async function remove(type: TaskTypeSettings) {
    const result = await deleteTaskTypeAction({ slug, taskTypeId: type.id });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setTaskTypes((prev) => prev.filter((item) => item.id !== type.id));
    toast.success("Task type removed");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div>
        <h2 className="font-medium">Task types</h2>
        <p className="text-sm text-muted-foreground">
          Shared across every project in this workspace. Tasks keep their data
          if a type is removed.
        </p>
      </div>

      <ul className="flex flex-col gap-2">
        {taskTypes.map((type) => (
          <li key={type.id} className="flex items-center gap-2">
            <input
              type="color"
              aria-label={`${type.name} colour`}
              value={type.color}
              onChange={(event) => void saveColor(type, event.target.value)}
              className="size-7 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
            />
            <Input
              defaultValue={type.name}
              onBlur={(event) => void saveName(type, event.target.value)}
              className="h-8 max-w-64"
              maxLength={40}
            />
            <ConfirmAction
              title={`Delete the “${type.name}” type?`}
              description="Tasks that use it keep everything else but lose this type."
              onConfirm={() => void remove(type)}
            >
              <Button
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label={`Delete ${type.name}`}
              >
                <Trash2Icon />
              </Button>
            </ConfirmAction>
          </li>
        ))}
      </ul>

      <form
        className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void add(event.currentTarget);
        }}
      >
        <input
          type="color"
          name="color"
          defaultValue="#6366f1"
          aria-label="New task type colour"
          className="size-7 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
        />
        <Input
          name="name"
          placeholder="New task type"
          className="h-8 max-w-64"
          maxLength={40}
          required
        />
        <Button type="submit" variant="outline" size="sm">
          <PlusIcon />
          Add type
        </Button>
      </form>
    </div>
  );
}
