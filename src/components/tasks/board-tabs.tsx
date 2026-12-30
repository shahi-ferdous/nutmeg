"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  LayersIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  createBoardAction,
  deleteBoardAction,
  renameBoardAction,
} from "@/server/actions/boards";

export type BoardOption = {
  id: string;
  name: string;
  taskCount: number;
  /** Admins, and whoever created the board, may rename or delete it. */
  canManage?: boolean;
};

/** `"all"` shows every board of the project at once. */
export type BoardSelection = string | "all";

type Editing =
  | { mode: "create" }
  | { mode: "rename"; board: BoardOption }
  | { mode: "delete"; board: BoardOption }
  | null;

export function BoardTabs({
  slug,
  projectId,
  boards,
  selected,
  counts,
  onSelect,
}: {
  slug: string;
  projectId: string;
  boards: BoardOption[];
  selected: BoardSelection;
  /** Live task counts per board (updates as tasks are added or moved). */
  counts: Record<string, number>;
  onSelect: (next: BoardSelection) => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const [name, setName] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [pending, setPending] = useState(false);

  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  // Every member can add a board, so the strip is always shown to offer it.

  function open(next: Editing) {
    setEditing(next);
    if (next?.mode === "rename") setName(next.board.name);
    else setName("");
    if (next?.mode === "delete") {
      setMoveTo(boards.find((b) => b.id !== next.board.id)?.id ?? "");
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || pending) return;
    setPending(true);
    if (editing.mode === "create") {
      const result = await createBoardAction({ slug, projectId, name });
      setPending(false);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`Board “${result.data.name}” created`);
      setEditing(null);
      router.refresh();
      onSelect(result.data.id);
    } else if (editing.mode === "rename") {
      const result = await renameBoardAction({
        slug,
        boardId: editing.board.id,
        name,
      });
      setPending(false);
      if (!result.ok) return void toast.error(result.error);
      setEditing(null);
      router.refresh();
    } else {
      const result = await deleteBoardAction({
        slug,
        boardId: editing.board.id,
        moveToBoardId: moveTo,
      });
      setPending(false);
      if (!result.ok) return void toast.error(result.error);
      const target = boards.find((b) => b.id === moveTo);
      toast.success(
        result.data.movedTasks > 0
          ? `Board deleted. ${result.data.movedTasks} task(s) moved to ${target?.name}.`
          : "Board deleted",
      );
      setEditing(null);
      if (selected === editing.board.id) onSelect(moveTo);
      router.refresh();
    }
  }

  const tab = (
    id: BoardSelection,
    label: string,
    count: number,
    board?: BoardOption,
  ) => {
    const active = selected === id;
    return (
      <div
        key={id}
        className={cn(
          "group flex shrink-0 items-center rounded-md",
          active ? "bg-muted text-foreground" : "text-muted-foreground",
        )}
      >
        <button
          type="button"
          onClick={() => onSelect(id)}
          aria-pressed={active}
          className="flex items-center gap-1.5 px-2.5 py-1 text-sm font-medium hover:text-foreground"
        >
          {id === "all" ? <LayersIcon className="size-3.5" /> : null}
          <span className="max-w-48 truncate">{label}</span>
          <span className="text-xs tabular-nums opacity-70">{count}</span>
        </button>
        {board?.canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Board options for ${board.name}`}
                className={cn(
                  "mr-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                  active && "opacity-100",
                )}
              >
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem
                onSelect={() => open({ mode: "rename", board })}
              >
                <PencilIcon />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                disabled={boards.length < 2}
                onSelect={() => open({ mode: "delete", board })}
              >
                <Trash2Icon />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <div className="thin-scrollbar flex items-center gap-1 overflow-x-auto border-b border-border/60 px-4 py-1.5">
        {boards.map((board) =>
          tab(board.id, board.name, counts[board.id] ?? 0, board),
        )}
        {boards.length > 1 ? tab("all", "All boards", total) : null}
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
          onClick={() => open({ mode: "create" })}
        >
          <PlusIcon />
          New board
        </Button>
      </div>

      <Dialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>
                {editing?.mode === "create"
                  ? "New board"
                  : editing?.mode === "rename"
                    ? "Rename board"
                    : `Delete “${editing?.mode === "delete" ? editing.board.name : ""}”?`}
              </DialogTitle>
              <DialogDescription>
                {editing?.mode === "create"
                  ? "Use boards to split a project up, for example one per module or area. They share the project's columns."
                  : editing?.mode === "delete"
                    ? "Its tasks aren't deleted. Choose the board they move to."
                    : "The new name is shown to everyone in the workspace."}
              </DialogDescription>
            </DialogHeader>

            {editing?.mode === "delete" ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="board-move-to">Move its tasks to</Label>
                <Select value={moveTo} onValueChange={setMoveTo}>
                  <SelectTrigger id="board-move-to" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {boards
                      .filter((b) => b.id !== editing.board.id)
                      .map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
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
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={editing?.mode === "delete" ? "destructive" : "default"}
                disabled={
                  pending ||
                  (editing?.mode === "delete" ? !moveTo : name.trim() === "")
                }
              >
                {pending
                  ? "Saving…"
                  : editing?.mode === "create"
                    ? "Create board"
                    : editing?.mode === "rename"
                      ? "Save"
                      : "Delete board"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
