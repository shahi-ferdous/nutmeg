"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  boardTaskCountAction,
  createBoardAction,
  deleteBoardAction,
  renameBoardAction,
} from "@/server/actions/boards";

export type SidebarBoard = { id: string; name: string; createdBy: string };

export type BoardEditing =
  | { mode: "create"; projectId: string; projectName: string }
  | { mode: "rename"; projectId: string; board: SidebarBoard }
  | {
      mode: "delete";
      projectId: string;
      board: SidebarBoard;
      /** The project's other boards, where the tasks can go. */
      others: SidebarBoard[];
    };

/**
 * New board, rename and delete, opened from the sidebar. Give it a fresh `key`
 * for each opening so its fields start empty.
 */
export function BoardDialog({
  slug,
  editing,
  onClose,
}: {
  slug: string;
  editing: BoardEditing | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [name, setName] = useState(
    editing?.mode === "rename" ? editing.board.name : "",
  );
  const [moveTo, setMoveTo] = useState(
    editing?.mode === "delete" ? (editing.others[0]?.id ?? "") : "",
  );
  const [fate, setFate] = useState<"move" | "delete">("move");
  const [taskCount, setTaskCount] = useState<number | null>(null);
  const [pending, setPending] = useState(false);

  const deleteBoardId = editing?.mode === "delete" ? editing.board.id : null;
  useEffect(() => {
    if (!deleteBoardId) return;
    let live = true;
    void boardTaskCountAction({ slug, boardId: deleteBoardId }).then(
      (result) => {
        if (live) setTaskCount(result.ok ? result.data : 0);
      },
    );
    return () => {
      live = false;
    };
  }, [slug, deleteBoardId]);

  if (!editing) return null;
  const projectHref = `/w/${slug}/p/${editing.projectId}`;
  const plural = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || pending) return;
    setPending(true);

    if (editing.mode === "create") {
      const result = await createBoardAction({
        slug,
        projectId: editing.projectId,
        name,
      });
      setPending(false);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`Board “${result.data.name}” created`);
      onClose();
      router.push(`${projectHref}?board=${result.data.id}`);
      router.refresh();
      return;
    }

    if (editing.mode === "rename") {
      const result = await renameBoardAction({
        slug,
        boardId: editing.board.id,
        name,
      });
      setPending(false);
      if (!result.ok) return void toast.error(result.error);
      onClose();
      router.refresh();
      return;
    }

    const deleting = fate === "delete" && (taskCount ?? 0) > 0;
    const result = await deleteBoardAction({
      slug,
      boardId: editing.board.id,
      moveToBoardId: deleting ? null : moveTo,
      deleteTasks: deleting,
    });
    setPending(false);
    if (!result.ok) return void toast.error(result.error);
    const target = editing.others.find((b) => b.id === moveTo);
    toast.success(
      result.data.deletedTasks > 0
        ? `Board and ${plural(result.data.deletedTasks)} deleted`
        : result.data.movedTasks > 0
          ? `Board deleted. ${plural(result.data.movedTasks)} moved to ${target?.name}.`
          : "Board deleted",
    );
    onClose();
    // Looking at the board that just went: show the project's first board.
    const board = new URLSearchParams(window.location.search).get("board");
    if (
      pathname === projectHref &&
      (board === editing.board.id || board === null)
    ) {
      router.push(projectHref);
    }
    router.refresh();
  }

  const isDelete = editing.mode === "delete";
  const them = taskCount === 1 ? "it" : "them";
  const hasTasks = isDelete && (taskCount ?? 0) > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              {editing.mode === "create"
                ? "New board"
                : editing.mode === "rename"
                  ? "Rename board"
                  : `Delete “${editing.board.name}”?`}
            </DialogTitle>
            <DialogDescription>
              {editing.mode === "create"
                ? `Add a board to ${editing.projectName}, for example one per module or area. Boards share the project's columns.`
                : editing.mode === "rename"
                  ? "The new name is shown to everyone in the workspace."
                  : taskCount === null
                    ? "Counting its tasks…"
                    : taskCount === 0
                      ? "This board has no tasks."
                      : `This board has ${plural(taskCount)}. What should happen to ${taskCount === 1 ? "it" : "them"}?`}
            </DialogDescription>
          </DialogHeader>

          {editing.mode === "delete" ? (
            hasTasks ? (
              <RadioGroup
                value={fate}
                onValueChange={(value) => setFate(value as "move" | "delete")}
                className="gap-3"
              >
                <div className="flex flex-col gap-2 rounded-lg p-3 ring-1 ring-foreground/10">
                  <Label className="flex items-center gap-2 font-medium">
                    <RadioGroupItem value="move" id="board-fate-move" />
                    Move {them} to another board
                  </Label>
                  {fate === "move" ? (
                    <Select value={moveTo} onValueChange={setMoveTo}>
                      <SelectTrigger
                        id="board-move-to"
                        aria-label="Board to move the tasks to"
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {editing.others.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1 rounded-lg p-3 ring-1 ring-foreground/10">
                  <Label className="flex items-center gap-2 font-medium">
                    <RadioGroupItem value="delete" id="board-fate-delete" />
                    Delete {them} too
                  </Label>
                  <p className="pl-6 text-xs text-muted-foreground">
                    {taskCount === 1
                      ? "The task is removed for everyone. This cannot be undone."
                      : `All ${taskCount} tasks are removed for everyone. This cannot be undone.`}
                  </p>
                </div>
              </RadioGroup>
            ) : null
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="board-name">Board name</Label>
              <Input
                id="board-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Login & sign-up"
                maxLength={60}
                autoFocus
                required
              />
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={isDelete ? "destructive" : "default"}
              disabled={
                pending ||
                (isDelete
                  ? taskCount === null ||
                    (hasTasks && fate === "move" && !moveTo)
                  : name.trim() === "")
              }
            >
              {pending
                ? "Saving…"
                : editing.mode === "create"
                  ? "Create board"
                  : editing.mode === "rename"
                    ? "Save"
                    : hasTasks && fate === "delete"
                      ? `Delete board and ${plural(taskCount ?? 0)}`
                      : "Delete board"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
