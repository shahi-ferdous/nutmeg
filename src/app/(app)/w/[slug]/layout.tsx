import { AppSidebar } from "@/components/app/app-sidebar";
import { CommandPalette } from "@/components/app/command-palette";
import { AvatarColorProvider } from "@/components/app/user-avatar";
import { listMembers } from "@/server/services/members";
import { requireMembership } from "@/server/auth-guard";
import { listWorkspaceBoards } from "@/server/services/boards";
import { listProjects } from "@/server/services/projects";
import {
  canCreateWorkspaceFrom,
  listWorkspacesForUser,
} from "@/server/services/workspaces";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export default async function WorkspaceLayout(props: LayoutProps<"/w/[slug]">) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);

  const [workspaces, projects, members, boards] = await Promise.all([
    listWorkspacesForUser(ctx.user.id),
    listProjects(ctx),
    listMembers(ctx),
    listWorkspaceBoards(ctx),
  ]);
  const avatarColors = Object.fromEntries(
    members.map((m) => [m.userId, m.avatarColor]),
  );

  return (
    <AvatarColorProvider colors={avatarColors}>
      <SidebarProvider>
        <AppSidebar
          workspace={{
            id: ctx.workspace.id,
            name: ctx.workspace.name,
            slug: ctx.workspace.slug,
          }}
          workspaces={workspaces.map((w) => ({
            id: w.id,
            name: w.name,
            slug: w.slug,
          }))}
          projects={projects.map((p) => ({
            id: p.id,
            name: p.name,
            boards: boards
              .filter((b) => b.projectId === p.id)
              .map((b) => ({ id: b.id, name: b.name, createdBy: b.createdBy })),
          }))}
          isAdmin={ctx.member.role === "admin"}
          canCreateWorkspace={canCreateWorkspaceFrom(workspaces)}
          user={{
            id: ctx.user.id,
            name: ctx.user.name,
            email: ctx.user.email,
            image: ctx.user.image,
          }}
        />
        <SidebarInset className="min-w-0">
          <CommandPalette
            workspace={{
              id: ctx.workspace.id,
              name: ctx.workspace.name,
              slug: ctx.workspace.slug,
            }}
            workspaces={workspaces.map((w) => ({
              id: w.id,
              name: w.name,
              slug: w.slug,
            }))}
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            isAdmin={ctx.member.role === "admin"}
          />
          {props.children}
        </SidebarInset>
      </SidebarProvider>
    </AvatarColorProvider>
  );
}
