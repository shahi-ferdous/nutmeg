"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckIcon, ChevronsUpDownIcon, PlusIcon } from "lucide-react";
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { createWorkspaceAction } from "@/server/actions/workspaces";

type WorkspaceOption = { id: string; name: string; slug: string };

export function WorkspaceSwitcher({
  current,
  workspaces,
  canCreate,
}: {
  current: WorkspaceOption;
  workspaces: WorkspaceOption[];
  canCreate: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    const result = await createWorkspaceAction({ name });
    if (!result.ok) {
      setPending(false);
      toast.error(result.error);
      return;
    }
    setPending(false);
    setOpen(false);
    setName("");
    router.push(`/w/${result.data.slug}`);
    router.refresh();
  }

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                size="lg"
                className="data-[state=open]:bg-sidebar-accent"
              >
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
                  {current.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{current.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    Workspace
                  </span>
                </div>
                <ChevronsUpDownIcon className="ml-auto size-4" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
              align="start"
              side="bottom"
              sideOffset={4}
            >
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                Workspaces
              </DropdownMenuLabel>
              {workspaces.map((workspace) => (
                <DropdownMenuItem key={workspace.id} asChild>
                  <Link href={`/w/${workspace.slug}`}>
                    <div className="flex size-6 items-center justify-center rounded-md border text-xs">
                      {workspace.name.slice(0, 1).toUpperCase()}
                    </div>
                    <span className="truncate">{workspace.name}</span>
                    {workspace.id === current.id ? (
                      <CheckIcon className="ml-auto size-4" />
                    ) : null}
                  </Link>
                </DropdownMenuItem>
              ))}
              {canCreate ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setOpen(true)}>
                    <PlusIcon />
                    Create workspace
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCreate}>
            <DialogHeader>
              <DialogTitle>Create a workspace</DialogTitle>
              <DialogDescription>
                Workspaces are fully isolated — members, projects and storage
                stay separate.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2 py-6">
              <Label htmlFor="new-workspace-name">Workspace name</Label>
              <Input
                id="new-workspace-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Acme Inc."
                minLength={2}
                maxLength={60}
                autoFocus
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                disabled={pending || name.trim().length < 2}
              >
                {pending ? "Creating…" : "Create workspace"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
