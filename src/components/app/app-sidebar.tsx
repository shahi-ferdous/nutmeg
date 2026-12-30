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
  PlusIcon,
  SettingsIcon,
  ZapIcon,
} from "lucide-react";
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
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

const SUPPORT_URL = "https://ferdoused.gumroad.com/coffee";

type WorkspaceOption = { id: string; name: string; slug: string };
type BoardLink = { id: string; name: string };
type ProjectOption = { id: string; name: string; boards: BoardLink[] };

/**
 * A project's boards, under its row. Only drawn when there is more than one:
 * a lone board is the project itself. Reads `?board=` to mark the open one;
 * the project page shows its first board when the parameter is absent.
 */
function ProjectBoards({
  href,
  boards,
  onProject,
  current,
}: {
  href: string;
  boards: BoardLink[];
  onProject: boolean;
  current: string | null;
}) {
  return (
    <SidebarMenuSub>
      {boards.map((board, index) => {
        const active =
          onProject &&
          (current === board.id ||
            (index === 0 &&
              (current === null || !boards.some((b) => b.id === current))));
        return (
          <SidebarMenuSubItem key={board.id}>
            <SidebarMenuSubButton asChild size="sm" isActive={active}>
              <Link href={`${href}?board=${board.id}`}>
                <span>{board.name}</span>
              </Link>
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
        );
      })}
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

        <SidebarContent>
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
                const hasBoards = project.boards.length > 1;
                const open = hasBoards && !collapsed.includes(project.id);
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
                    {hasBoards ? (
                      <>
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
                                href={href}
                                boards={project.boards}
                                onProject={false}
                                current={null}
                              />
                            }
                          >
                            <ProjectBoardsWithParams
                              href={href}
                              boards={project.boards}
                              onProject={onProject}
                            />
                          </Suspense>
                        ) : null}
                      </>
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
    </>
  );
}
