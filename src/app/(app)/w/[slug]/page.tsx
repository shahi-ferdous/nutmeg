import Link from "next/link";
import { redirect } from "next/navigation";
import { FolderPlusIcon } from "lucide-react";
import { CreateProjectDialog } from "@/components/projects/create-project-dialog";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { Button } from "@/components/ui/button";
import { requireMembership } from "@/server/auth-guard";
import { listProjects } from "@/server/services/projects";

export default async function WorkspaceIndexPage(
  props: PageProps<"/w/[slug]">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);
  const projects = await listProjects(ctx);

  if (projects.length > 0) {
    redirect(`/w/${slug}/p/${projects[0].id}`);
  }

  const isAdmin = ctx.member.role === "admin";

  return (
    <div className="flex h-svh flex-col">
      <WorkspaceHeader title={ctx.workspace.name} subtitle="No projects yet" />
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <div className="flex size-11 items-center justify-center rounded-xl bg-accent">
            <FolderPlusIcon className="size-5 text-accent-foreground" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="font-medium">Create your first project</h2>
            <p className="text-sm text-muted-foreground">
              Projects hold their own board columns and tasks. Each project can
              have a workflow that fits the work.
            </p>
          </div>
          {isAdmin ? (
            <CreateProjectDialog
              slug={slug}
              trigger={<Button>New project</Button>}
            />
          ) : (
            <Button variant="outline" asChild>
              <Link href="/">Back home</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
