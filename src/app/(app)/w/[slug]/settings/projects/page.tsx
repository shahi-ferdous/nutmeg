import { ProjectsSettings } from "@/components/settings/projects-settings";
import { requireMembership } from "@/server/auth-guard";
import {
  listProjects,
  listWorkspaceStatuses,
} from "@/server/services/projects";

export default async function ProjectsSettingsPage(
  props: PageProps<"/w/[slug]/settings/projects">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug, "admin");

  const [projects, statuses] = await Promise.all([
    listProjects(ctx, { includeArchived: true }),
    listWorkspaceStatuses(ctx),
  ]);

  return (
    <ProjectsSettings
      slug={slug}
      projects={projects.map((project) => ({
        id: project.id,
        name: project.name,
        description: project.description,
        openTaskCount: project.openTaskCount,
      }))}
      statuses={statuses.map((status) => ({
        id: status.id,
        projectId: status.projectId,
        name: status.name,
        color: status.color,
        category: status.category,
        sortOrder: status.sortOrder,
      }))}
    />
  );
}
