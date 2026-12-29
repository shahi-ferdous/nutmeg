"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  CalendarClockIcon,
  CircleDotIcon,
  FolderIcon,
  FileSpreadsheetIcon,
  LayoutGridIcon,
  SettingsIcon,
  ZapIcon,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { searchWorkspaceTasksAction } from "@/server/actions/tasks";
import type { TaskSearchResult } from "@/server/services/tasks";

type PaletteProject = { id: string; name: string };
type PaletteWorkspace = { id: string; name: string; slug: string };

export const OPEN_COMMAND_PALETTE_EVENT = "nutmeg:open-command-palette";

export function CommandPalette({
  workspace,
  workspaces,
  projects,
  isAdmin,
}: {
  workspace: PaletteWorkspace;
  workspaces: PaletteWorkspace[];
  projects: PaletteProject[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [taskResults, setTaskResults] = useState<{
    term: string;
    items: TaskSearchResult[];
  }>({ term: "", items: [] });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((previous) => !previous);
      }
    }
    function onOpenRequest() {
      setOpen(true);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenRequest);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenRequest);
    };
  }, []);

  // Debounced task search. Results are tagged with the term they answer, so a
  // slow response for an older term is never shown for a newer one.
  const term = query.trim();
  useEffect(() => {
    if (!open || term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await searchWorkspaceTasksAction({
        slug: workspace.slug,
        term,
      });
      if (!cancelled && result.ok) {
        setTaskResults({ term, items: result.data });
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, term, workspace.slug]);

  const tasks =
    term.length >= 2 && taskResults.term === term ? taskResults.items : [];

  // cmdk's own filtering is off (it would hide server results), so match the
  // static entries here.
  const needle = term.toLowerCase();
  const matches = (label: string) =>
    needle === "" || label.toLowerCase().includes(needle);

  const filteredProjects = useMemo(
    () => projects.filter((project) => matches(project.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, needle],
  );

  const viewItems = [
    { href: "my-tasks", label: "My Tasks", icon: <CalendarClockIcon /> },
    { href: "capture", label: "Quick capture", icon: <ZapIcon /> },
    {
      href: "import",
      label: "Import tasks from a spreadsheet",
      icon: <FileSpreadsheetIcon />,
    },
  ].filter((item) => matches(item.label));

  const settingsItems = isAdmin
    ? [
        { href: "members", label: "Members & invites", icon: <SettingsIcon /> },
        {
          href: "projects",
          label: "Projects & statuses",
          icon: <LayoutGridIcon />,
        },
        { href: "task-types", label: "Task types", icon: <LayoutGridIcon /> },
        { href: "storage", label: "Storage", icon: <LayoutGridIcon /> },
        {
          href: "integrations",
          label: "Integrations & API tokens",
          icon: <LayoutGridIcon />,
        },
      ].filter((item) => matches(item.label))
    : [];

  const otherWorkspaces = workspaces
    .filter((item) => item.id !== workspace.id)
    .filter((item) => matches(item.name));

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setQuery("");
  }

  function go(href: string) {
    handleOpenChange(false);
    router.push(href);
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={handleOpenChange}
      shouldFilter={false}
      title="Command palette"
      description="Search tasks or jump to a project or view"
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search tasks, or jump to a project…"
      />
      <CommandList>
        <CommandEmpty>
          {term.length >= 2
            ? "No matching tasks or pages."
            : "Type to search tasks."}
        </CommandEmpty>

        {tasks.length > 0 ? (
          <CommandGroup heading="Tasks">
            {tasks.map((item) => (
              <CommandItem
                key={item.id}
                value={`task-${item.id}`}
                onSelect={() =>
                  go(`/w/${workspace.slug}/p/${item.projectId}?task=${item.id}`)
                }
              >
                <CircleDotIcon />
                <span className="min-w-0 flex-1 truncate">{item.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {item.projectName} · {item.statusName}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}

        {viewItems.length > 0 ? (
          <CommandGroup heading="Views">
            {viewItems.map((item) => (
              <CommandItem
                key={item.href}
                value={`view-${item.href}`}
                onSelect={() => go(`/w/${workspace.slug}/${item.href}`)}
              >
                {item.icon}
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}

        {filteredProjects.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Projects">
              {filteredProjects.map((project) => (
                <CommandItem
                  key={project.id}
                  value={`${project.name} ${project.id}`}
                  onSelect={() => go(`/w/${workspace.slug}/p/${project.id}`)}
                >
                  <FolderIcon />
                  {project.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {settingsItems.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Settings">
              {settingsItems.map((item) => (
                <CommandItem
                  key={item.href}
                  value={`settings-${item.href}`}
                  onSelect={() =>
                    go(`/w/${workspace.slug}/settings/${item.href}`)
                  }
                >
                  {item.icon}
                  {item.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {otherWorkspaces.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Switch workspace">
              {otherWorkspaces.map((item) => (
                <CommandItem
                  key={item.id}
                  value={`workspace-${item.id}`}
                  onSelect={() => go(`/w/${item.slug}`)}
                >
                  <FolderIcon />
                  {item.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
