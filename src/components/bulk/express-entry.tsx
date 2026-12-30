"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRightIcon,
  CheckCircle2Icon,
  ImagePlusIcon,
  Loader2Icon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buildDescription, parseCapture } from "@/lib/capture";
import { imagesFrom } from "@/lib/pasted-images";
import { uploadImageFile } from "@/lib/upload";
import { createTasksBatchAction } from "@/server/actions/tasks";
import type { BulkData } from "@/server/services/bulk-data";

type Entry = {
  id: string;
  text: string;
  images: string[];
  assigneeId: string | null; // explicit override
};

const SELECT =
  "h-9 rounded-lg border border-input bg-background px-2.5 text-sm";

export function ExpressEntry({
  slug,
  projects,
  members,
  taskTypes,
}: { slug: string } & BulkData) {
  const storageKey = `nutmeg:capture:${slug}`;
  // First the person says where the tasks go, then they write them. The
  // destination step always comes first, so nobody types into the wrong
  // project or board without noticing.
  const [stage, setStage] = useState<"destination" | "entry">("destination");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [boardId, setBoardId] = useState(projects[0]?.boards[0]?.id ?? "");
  const [assigneeId, setAssigneeId] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  const [staged, setStaged] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<
    { id: string; title: string }[] | null
  >(null);
  const [loaded, setLoaded] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [shortcut, setShortcut] = useState("Ctrl+Enter");
  useEffect(() => {
    queueMicrotask(() => {
      if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘+Enter");
    });
  }, []);

  const project = projects.find((p) => p.id === projectId) ?? projects[0];
  const board =
    project?.boards.find((b) => b.id === boardId) ?? project?.boards[0];

  function chooseProject(id: string) {
    setProjectId(id);
    setBoardId(projects.find((p) => p.id === id)?.boards[0]?.id ?? "");
  }

  // Restore the draft so a refresh or crash loses nothing.
  useEffect(() => {
    // Deferred: localStorage is unavailable during SSR, and this runs once.
    queueMicrotask(() => {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const d = JSON.parse(raw) as {
            projectId?: string;
            boardId?: string;
            assigneeId?: string;
            entries?: Entry[];
          };
          const saved = projects.find((p) => p.id === d.projectId);
          if (saved) {
            setProjectId(saved.id);
            setBoardId(
              saved.boards.find((b) => b.id === d.boardId)?.id ??
                saved.boards[0]?.id ??
                "",
            );
          }
          if (d.assigneeId) setAssigneeId(d.assigneeId);
          if (Array.isArray(d.entries)) setEntries(d.entries);
        }
      } catch {
        // ignore a corrupt draft
      }
      setLoaded(true);
    });
  }, [storageKey, projects]);

  useEffect(() => {
    if (!loaded) return;
    localStorage.setItem(
      storageKey,
      JSON.stringify({ projectId, boardId, assigneeId, entries }),
    );
  }, [loaded, storageKey, projectId, boardId, assigneeId, entries]);

  const parseContext = useMemo(
    () => ({ members, taskTypes }),
    [members, taskTypes],
  );

  async function addFiles(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return;
    setUploading((n) => n + images.length);
    for (const file of images) {
      const path = await uploadImageFile(slug, file, null);
      setUploading((n) => n - 1);
      if (path) setStaged((s) => [...s, path]);
    }
  }

  // Paste a screenshot anywhere on the page: it lands in the card above.
  // Reads `items` as well as `files`, since some browsers fill only one.
  const addFilesRef = useRef(addFiles);
  useEffect(() => {
    addFilesRef.current = addFiles;
  });
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      // A field that already took the paste (a rich-text editor) wins.
      if (e.defaultPrevented) return;
      const files = imagesFrom(e.clipboardData);
      if (files.length > 0) {
        e.preventDefault();
        void addFilesRef.current(files);
      }
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  function addEntry() {
    if (!text.trim() && staged.length === 0) return;
    if (uploading > 0) {
      toast.message("Wait for the upload to finish.");
      return;
    }
    setEntries((e) => [
      ...e,
      {
        id: crypto.randomUUID(),
        text: text.trim(),
        images: staged,
        assigneeId: null,
      },
    ]);
    setText("");
    setStaged([]);
  }

  function patch(id: string, change: Partial<Entry>) {
    setEntries((all) =>
      all.map((e) => (e.id === id ? { ...e, ...change } : e)),
    );
  }

  async function createAll() {
    if (!project || entries.length === 0) return;
    setCreating(true);
    const items = entries.map((entry, index) => {
      const parsed = parseCapture(entry.text, parseContext);
      const title =
        parsed.title ||
        (entry.images.length > 0
          ? `Screenshot ${index + 1}`
          : `Task ${index + 1}`);
      return {
        title,
        description: buildDescription(parsed.detailLines, entry.images),
        taskTypeId: parsed.taskTypeId,
        assigneeId:
          entry.assigneeId ?? parsed.assigneeId ?? (assigneeId || null),
        deadline: parsed.deadline ? parsed.deadline.toISOString() : null,
      };
    });
    const response = await createTasksBatchAction({
      slug,
      projectId: project.id,
      statusId: project.statuses[0].id,
      boardId: board?.id ?? null,
      items,
    });
    setCreating(false);
    if (!response.ok) {
      toast.error(response.error);
      return;
    }
    setCreated(response.data);
    setEntries([]);
    localStorage.removeItem(storageKey);
  }

  if (projects.length === 0) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        Create a project first. Express entry adds tasks to a project.
      </p>
    );
  }

  const destinationName = board
    ? `${project?.name} › ${board.name}`
    : (project?.name ?? "");
  const projectHref = `/w/${slug}/p/${project?.id}${board ? `?board=${board.id}` : ""}`;

  if (created) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
        <div className="flex items-center gap-2 font-medium">
          <CheckCircle2Icon className="size-5 text-emerald-600" />
          Created {created.length} {created.length === 1 ? "task" : "tasks"} in{" "}
          {destinationName}
        </div>
        <ul className="flex flex-col gap-1 text-sm">
          {created.map((t) => (
            <li key={t.id}>
              <Link
                className="hover:underline"
                href={`/w/${slug}/p/${project?.id}?task=${t.id}`}
              >
                {t.title}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button asChild>
            <Link href={projectHref}>
              {board ? "Open board" : "Open project"}
            </Link>
          </Button>
          <Button variant="outline" onClick={() => setCreated(null)}>
            Add more
          </Button>
        </div>
      </div>
    );
  }

  if (stage === "destination") {
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-5 p-4 sm:p-6">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Step 1 of 2
          </p>
          <h2 className="text-lg font-semibold">
            Where should these tasks go?
          </h2>
          <p className="text-sm text-muted-foreground">
            Every task you add next is created here. You can change it later
            from the top of the page.
          </p>
        </div>
        <form
          className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
          onSubmit={(e) => {
            e.preventDefault();
            setStage("entry");
          }}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Project
            <select
              id="express-project"
              className={`${SELECT} h-10 w-full font-normal`}
              value={project?.id ?? ""}
              onChange={(e) => chooseProject(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Board
            <select
              id="express-board"
              className={`${SELECT} h-10 w-full font-normal`}
              value={board?.id ?? ""}
              onChange={(e) => setBoardId(e.target.value)}
              disabled={!project || project.boards.length === 0}
            >
              {(project?.boards ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
            New tasks go to the top of{" "}
            <span className="font-medium text-foreground">
              {project?.statuses[0].name}
            </span>{" "}
            on{" "}
            <span className="font-medium text-foreground">
              {destinationName}
            </span>
            .
          </p>
          {entries.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              You have {entries.length} queued{" "}
              {entries.length === 1 ? "task" : "tasks"} from before. They will
              go here too.
            </p>
          ) : null}
          <Button type="submit" className="self-end">
            Continue <ArrowRightIcon />
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
        <span className="text-muted-foreground">Adding to</span>
        <span
          className="min-w-0 truncate font-medium"
          data-testid="express-destination"
        >
          {destinationName}
        </span>
        <span className="text-muted-foreground">
          · {project?.statuses[0].name}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={() => setStage("destination")}
        >
          Change
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Default assignee
          <select
            className={SELECT}
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <p className="pb-2 text-xs text-muted-foreground">
          Tip: start with “Bug:”, add @name or “due fri”.
        </p>
      </div>

      <div
        className="flex flex-col gap-2 rounded-xl bg-card p-3 ring-1 ring-foreground/10"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void addFiles(imagesFrom(e.dataTransfer));
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              addEntry();
            }
          }}
          rows={4}
          placeholder="Describe the task. Paste a screenshot, a link or notes."
          className="resize-none bg-transparent text-sm outline-none"
          autoFocus
        />
        {staged.length > 0 || uploading > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {staged.map((src) => (
              <div key={src} className="group relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={src}
                  alt=""
                  className="h-16 rounded-md object-cover ring-1 ring-foreground/10"
                />
                <button
                  type="button"
                  aria-label="Remove image"
                  className="absolute -right-1.5 -top-1.5 rounded-full bg-background p-0.5 shadow ring-1 ring-foreground/20"
                  onClick={() => setStaged((s) => s.filter((x) => x !== src))}
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            ))}
            {uploading > 0 ? (
              <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
            ) : null}
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlusIcon /> Add images
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button
          type="button"
          size="icon-lg"
          className="rounded-full"
          aria-label="Add as a task"
          disabled={(!text.trim() && staged.length === 0) || uploading > 0}
          onClick={addEntry}
        >
          <PlusIcon />
        </Button>
        <p className="text-sm text-muted-foreground">
          <span className="sm:hidden">Tap + to add this as a task.</span>
          <span className="hidden sm:inline">
            Click + or press{" "}
            <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              {shortcut}
            </kbd>{" "}
            to add this as a task.
          </span>
        </p>
      </div>

      {entries.length > 0 ? (
        <h2 className="text-sm font-medium text-muted-foreground">
          Ready to create ({entries.length})
        </h2>
      ) : null}
      <ul className="flex flex-col gap-3">
        {entries.map((entry, index) => {
          const parsed = parseCapture(entry.text, parseContext);
          const who =
            entry.assigneeId ?? parsed.assigneeId ?? (assigneeId || null);
          return (
            <li
              key={entry.id}
              className="flex flex-col gap-2 rounded-xl bg-card p-3 ring-1 ring-foreground/10"
            >
              <div className="flex items-start gap-2">
                <span className="mt-1 text-xs tabular-nums text-muted-foreground">
                  {index + 1}
                </span>
                <textarea
                  value={entry.text}
                  onChange={(e) => patch(entry.id, { text: e.target.value })}
                  rows={Math.min(6, Math.max(1, entry.text.split("\n").length))}
                  placeholder={
                    entry.images.length ? "Add a title or notes (optional)" : ""
                  }
                  className="min-h-8 flex-1 resize-none rounded-md bg-transparent text-sm outline-none"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove"
                  onClick={() =>
                    setEntries((all) => all.filter((e) => e.id !== entry.id))
                  }
                >
                  <Trash2Icon />
                </Button>
              </div>
              {entry.images.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {entry.images.map((src) => (
                    <div key={src} className="group relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={src}
                        alt=""
                        className="h-20 rounded-md object-cover ring-1 ring-foreground/10"
                      />
                      <button
                        type="button"
                        aria-label="Remove image"
                        className="absolute -right-1.5 -top-1.5 hidden rounded-full bg-background p-0.5 shadow ring-1 ring-foreground/20 group-hover:block"
                        onClick={() =>
                          patch(entry.id, {
                            images: entry.images.filter((s) => s !== src),
                          })
                        }
                      >
                        <XIcon className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {parsed.title ||
                    (entry.images.length
                      ? `Screenshot ${index + 1}`
                      : "Untitled")}
                </span>
                {parsed.taskTypeId ? (
                  <span className="rounded bg-muted px-1.5 py-0.5">
                    {taskTypes.find((t) => t.id === parsed.taskTypeId)?.name}
                  </span>
                ) : null}
                {parsed.deadline ? (
                  <span className="rounded bg-muted px-1.5 py-0.5">
                    due {parsed.deadline.toLocaleDateString()}
                  </span>
                ) : null}
                <select
                  aria-label="Assignee"
                  className="ml-auto h-7 rounded-md border border-input bg-background px-1.5 text-xs"
                  value={who ?? ""}
                  onChange={(e) =>
                    patch(entry.id, { assigneeId: e.target.value || null })
                  }
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <span className="text-sm text-muted-foreground">
          {entries.length === 0
            ? "Nothing queued yet"
            : `${entries.length} ${entries.length === 1 ? "task" : "tasks"} ready`}
        </span>
        <Button
          disabled={entries.length === 0 || creating || uploading > 0}
          onClick={() => void createAll()}
        >
          {creating ? <Loader2Icon className="animate-spin" /> : null}
          {entries.length === 1
            ? "Create the task"
            : entries.length > 1
              ? `Create all ${entries.length} tasks`
              : "Create tasks"}
        </Button>
      </div>
    </div>
  );
}
