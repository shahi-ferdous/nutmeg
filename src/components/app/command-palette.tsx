"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CalendarClockIcon,
  FolderIcon,
  LayoutGridIcon,
  SettingsIcon,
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

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command palette"
      description="Jump to a project or view"
    >
      <CommandInput placeholder="Where do you want to go?" />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>

        <CommandGroup heading="Views">
          <CommandItem onSelect={() => go(`/w/${workspace.slug}/my-tasks`)}>
            <CalendarClockIcon />
            My Tasks
          </CommandItem>
        </CommandGroup>

        {projects.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Projects">
              {projects.map((project) => (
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

        {isAdmin ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Settings">
              <CommandItem
                onSelect={() => go(`/w/${workspace.slug}/settings/members`)}
              >
                <SettingsIcon />
                Members & invites
              </CommandItem>
              <CommandItem
                onSelect={() => go(`/w/${workspace.slug}/settings/projects`)}
              >
                <LayoutGridIcon />
                Projects & statuses
              </CommandItem>
              <CommandItem
                onSelect={() => go(`/w/${workspace.slug}/settings/task-types`)}
              >
                <LayoutGridIcon />
                Task types
              </CommandItem>
              <CommandItem
                onSelect={() => go(`/w/${workspace.slug}/settings/storage`)}
              >
                <LayoutGridIcon />
                Storage
              </CommandItem>
            </CommandGroup>
          </>
        ) : null}

        {workspaces.length > 1 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Switch workspace">
              {workspaces
                .filter((item) => item.id !== workspace.id)
                .map((item) => (
                  <CommandItem
                    key={item.id}
                    value={item.name}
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
