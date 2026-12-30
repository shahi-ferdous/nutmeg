"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3Icon,
  CalendarClockIcon,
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
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";

const SUPPORT_URL = "https://ferdoused.gumroad.com/coffee";

type WorkspaceOption = { id: string; name: string; slug: string };
type ProjectOption = { id: string; name: string };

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
                return (
                  <SidebarMenuItem key={project.id}>
                    <SidebarMenuButton
                      asChild
                      isActive={pathname.startsWith(href)}
                      tooltip={project.name}
                    >
                      <Link href={href}>
                        <FolderIcon />
                        <span>{project.name}</span>
                      </Link>
                    </SidebarMenuButton>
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
