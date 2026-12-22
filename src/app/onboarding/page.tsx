import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { CreateWorkspaceForm } from "@/components/onboarding/create-workspace-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { requireUser } from "@/server/auth-guard";
import { listWorkspacesForUser } from "@/server/services/workspaces";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function OnboardingPage() {
  const user = await requireUser();
  const workspaces = await listWorkspacesForUser(user.id);

  return (
    <div className="flex min-h-svh flex-col">
      <header className="mx-auto flex w-full max-w-2xl items-center justify-between px-6 py-5">
        <span className="flex items-center gap-2 font-semibold">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            N
          </span>
          Nutmeg
        </span>
        <ThemeToggle />
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-6 pb-24">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">
            Create a workspace
          </h1>
          <p className="text-sm text-muted-foreground">
            Hi {user.name.split(" ")[0]} — workspaces hold your projects,
            members and storage. Create your first one to get going.
          </p>
        </div>

        <CreateWorkspaceForm />

        {workspaces.length > 0 ? (
          <div className="flex flex-col gap-3 border-t border-border/60 pt-6">
            <p className="text-xs font-medium text-muted-foreground uppercase">
              Your workspaces
            </p>
            <ul className="flex flex-col gap-1">
              {workspaces.map((workspace) => (
                <li key={workspace.id}>
                  <Link
                    href={`/w/${workspace.slug}`}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-muted"
                  >
                    <span className="font-medium">{workspace.name}</span>
                    <ArrowRightIcon className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </main>
    </div>
  );
}
