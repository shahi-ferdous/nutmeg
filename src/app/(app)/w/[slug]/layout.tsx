import { AppSidebar } from "@/components/app/app-sidebar";
import { CommandPalette } from "@/components/app/command-palette";
import { requireMembership } from "@/server/auth-guard";
import { listProjects } from "@/server/services/projects";
import {
  canCreateWorkspaceFrom,
  listWorkspacesForUser,
} from "@/server/services/workspaces";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export default async function WorkspaceLayout(props: LayoutProps<"/w/[slug]">) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);

  const [workspaces, projects] = await Promise.all([
    listWorkspacesForUser(ctx.user.id),
    listProjects(ctx),
  ]);

  return (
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
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        isAdmin={ctx.member.role === "admin"}
        canCreateWorkspace={canCreateWorkspaceFrom(workspaces)}
        user={{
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
  );
}
