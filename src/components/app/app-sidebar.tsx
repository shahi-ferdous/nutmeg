"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import {
  BarChart3Icon,
  CalendarClockIcon,
  ChevronRightIcon,
  FolderIcon,
  FileSpreadsheetIcon,
  HeartIcon,
  LayersIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
  ZapIcon,
} from "lucide-react";
import {
  BoardDialog,
  type BoardEditing,
  type SidebarBoard,
} from "@/components/boards/board-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreateProjectDialog } from "@/components/projects/create-project-dialog";
import { UserMenu } from "@/components/app/user-menu";
import { WorkspaceSwitcher } from "@/components/app/workspace-switcher";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

const SUPPORT_URL = "https://ferdoused.gumroad.com/coffee";

type WorkspaceOption = { id: string; name: string; slug: string };
type ProjectOption = { id: string; name: string; boards: SidebarBoard[] };

/**
 * A project's boards, under its row, with *All boards* (when there are
 * several) and *New board*. Reads `?board=` to mark the open one; the project
 * page shows its first board when the parameter is absent.
 */
function ProjectBoards({
  href,
  project,
  onProject,
  current,
  canManage,
  onEdit,
}: {
  href: string;
  project: ProjectOption;
  onProject: boolean;
  current: string | null;
  canManage: (board: SidebarBoard) => boolean;
  onEdit: (editing: BoardEditing) => void;
}) {
  const boards = project.boards;
  const known = current === "all" || boards.some((b) => b.id === current);
  return (
    <SidebarMenuSub>
      {boards.map((board, index) => {
        const active =
          onProject && (current === board.id || (index === 0 && !known));
        return (
          <SidebarMenuSubItem key={board.id}>
            <SidebarMenuSubButton
              asChild
              size="sm"
              isActive={active}
              className={canManage(board) ? "pr-7" : undefined}
            >
              <Link href={`${href}?board=${board.id}`}>
                <span>{board.name}</span>
              </Link>
            </SidebarMenuSubButton>
            {canManage(board) ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Board options for ${board.name}`}
                    className="absolute top-1/2 right-0.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-sidebar-foreground/70 outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:opacity-100 md:opacity-0 md:group-hover/menu-sub-item:opacity-100"
                  >
                    <MoreHorizontalIcon className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="start">
                  <DropdownMenuItem
                    onSelect={() =>
                      onEdit({ mode: "rename", projectId: project.id, board })
                    }
                  >
                    <PencilIcon />
                    Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={boards.length < 2}
                    onSelect={() =>
                      onEdit({
                        mode: "delete",
                        projectId: project.id,
                        board,
                        others: boards.filter((b) => b.id !== board.id),
                      })
                    }
                  >
                    <Trash2Icon />
                    {boards.length < 2
                      ? "Delete (it's the only board)"
                      : "Delete"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </SidebarMenuSubItem>
        );
      })}
      {boards.length > 1 ? (
        <SidebarMenuSubItem>
          <SidebarMenuSubButton
            asChild
            size="sm"
            isActive={onProject && current === "all"}
          >
            <Link href={`${href}?board=all`}>
              <LayersIcon />
              <span>All boards</span>
            </Link>
          </SidebarMenuSubButton>
        </SidebarMenuSubItem>
      ) : null}
      <SidebarMenuSubItem>
        <SidebarMenuSubButton asChild size="sm">
          <button
            type="button"
            className="w-full text-sidebar-foreground/70 [&>svg]:text-sidebar-foreground/70"
            onClick={() =>
              onEdit({
                mode: "create",
                projectId: project.id,
                projectName: project.name,
              })
            }
          >
            <PlusIcon />
            <span>New board</span>
          </button>
        </SidebarMenuSubButton>
      </SidebarMenuSubItem>
    </SidebarMenuSub>
  );
}

function ProjectBoardsWithParams(
  props: Omit<React.ComponentProps<typeof ProjectBoards>, "current">,
) {
  const current = useSearchParams().get("board");
  return <ProjectBoards {...props} current={current} />;
}

export function AppSidebar({
  workspace,
  workspaces,
  projects,
  isAdmin,
  canCreateWorkspace,
  user,
}: {
  workspace: WorkspaceOption;
  workspaces: WorkspaceOption[];
  projects: ProjectOption[];
  isAdmin: boolean;
  canCreateWorkspace: boolean;
  user: { id: string; name: string; email: string; image: string | null };
}) {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();
  const collapsedKey = `nutmeg:sidebar:collapsed:${workspace.slug}`;
  // Projects whose board list is folded away; remembered per workspace.
  const [collapsed, setCollapsed] = useState<string[]>([]);
  useEffect(() => {
    // Deferred: localStorage is unavailable during the server render.
    queueMicrotask(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(collapsedKey) ?? "[]");
        if (Array.isArray(saved)) setCollapsed(saved.map(String));
      } catch {
        // ignore a corrupt value
      }
    });
  }, [collapsedKey]);

  // Any member can add a board; an admin or the board's creator can rename
  // or delete it (the server checks this too).
  const canManage = (board: SidebarBoard) =>
    isAdmin || board.createdBy === user.id;
  const [boardDialog, setBoardDialog] = useState<{
    key: number;
    editing: BoardEditing;
  } | null>(null);
  function openBoardDialog(editing: BoardEditing) {
    setBoardDialog((prev) => ({ key: (prev?.key ?? 0) + 1, editing }));
  }

  function toggleProject(projectId: string) {
    setCollapsed((prev) => {
      const next = prev.includes(projectId)
        ? prev.filter((id) => id !== projectId)
        : [...prev, projectId];
      localStorage.setItem(collapsedKey, JSON.stringify(next));
      return next;
    });
  }

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <WorkspaceSwitcher
            current={workspace}
            workspaces={workspaces}
            canCreate={canCreateWorkspace}
          />
        </SidebarHeader>

        <SidebarContent
          // On phones the sidebar slides over the page: close it once a link
          // (a view, project or board) is tapped.
          onClick={(event) => {
            if (isMobile && (event.target as Element).closest("a[href]")) {
              setOpenMobile(false);
            }
          }}
        >
          <SidebarGroup>
            <SidebarGroupLabel>Views</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === `/w/${workspace.slug}/my-tasks`}
                  tooltip="My Tasks"
                >
                  <Link href={`/w/${workspace.slug}/my-tasks`}>
                    <CalendarClockIcon />
                    <span>My Tasks</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === `/w/${workspace.slug}/express`}
                  tooltip="Express entry"
                >
                  <Link href={`/w/${workspace.slug}/express`}>
                    <ZapIcon />
                    <span>Express entry</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === `/w/${workspace.slug}/import`}
                  tooltip="Import tasks"
                >
                  <Link href={`/w/${workspace.slug}/import`}>
                    <FileSpreadsheetIcon />
                    <span>Import tasks</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {isAdmin ? (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === `/w/${workspace.slug}/report`}
                    tooltip="Team report"
                  >
                    <Link href={`/w/${workspace.slug}/report`}>
                      <BarChart3Icon />
                      <span>Team report</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ) : null}
            </SidebarMenu>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel>Projects</SidebarGroupLabel>
            <SidebarMenu>
              {projects.map((project) => {
                const href = `/w/${workspace.slug}/p/${project.id}`;
                const onProject =
                  pathname === href || pathname.startsWith(`${href}/`);
                const open = !collapsed.includes(project.id);
                const boardsProps = {
                  href,
                  project,
                  canManage,
                  onEdit: openBoardDialog,
                };
                return (
                  <SidebarMenuItem key={project.id}>
                    <SidebarMenuButton
                      asChild
                      // With its boards showing, the open board is marked
                      // instead of the project.
                      isActive={onProject && !open}
                      tooltip={project.name}
                    >
                      <Link href={href}>
                        <FolderIcon />
                        <span>{project.name}</span>
                      </Link>
                    </SidebarMenuButton>
                    <SidebarMenuAction
                      aria-label={
                        open
                          ? `Hide ${project.name} boards`
                          : `Show ${project.name} boards`
                      }
                      aria-expanded={open}
                      onClick={() => toggleProject(project.id)}
                    >
                      <ChevronRightIcon
                        className={cn(
                          "transition-transform",
                          open && "rotate-90",
                        )}
                      />
                    </SidebarMenuAction>
                    {open ? (
                      <Suspense
                        fallback={
                          <ProjectBoards
                            {...boardsProps}
                            onProject={false}
                            current={null}
                          />
                        }
                      >
                        <ProjectBoardsWithParams
                          {...boardsProps}
                          onProject={onProject}
                        />
                      </Suspense>
                    ) : null}
                  </SidebarMenuItem>
                );
              })}

              {isAdmin ? (
                <SidebarMenuItem>
                  <CreateProjectDialog
                    slug={workspace.slug}
                    trigger={
                      <SidebarMenuButton tooltip="New project">
                        <PlusIcon />
                        <span>New project</span>
                      </SidebarMenuButton>
                    }
                  />
                </SidebarMenuItem>
              ) : null}

              {projects.length === 0 && !isAdmin ? (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">
                  No projects yet.
                </p>
              ) : null}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter>
          <SidebarMenu>
            {isAdmin ? (
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={pathname.startsWith(
                    `/w/${workspace.slug}/settings`,
                  )}
                  tooltip="Settings"
                >
                  <Link href={`/w/${workspace.slug}/settings/members`}>
                    <SettingsIcon />
                    <span>Settings</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ) : null}
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Support the project">
                <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
                  <HeartIcon className="text-rose-500" />
                  <span>Support</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <UserMenu
            user={user}
            profileHref={`/w/${workspace.slug}/account`}
            settingsHref={
              isAdmin ? `/w/${workspace.slug}/settings/members` : null
            }
          />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      {boardDialog ? (
        <BoardDialog
          key={boardDialog.key}
          slug={workspace.slug}
          editing={boardDialog.editing}
          onClose={() => setBoardDialog(null)}
        />
      ) : null}
    </>
  );
}
