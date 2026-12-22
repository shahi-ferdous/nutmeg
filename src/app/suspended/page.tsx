import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PauseCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getMembershipBySlug, requireUser } from "@/server/auth-guard";

export const metadata: Metadata = {
  title: "Workspace suspended",
  robots: { index: false },
};

/**
 * Landing page for members of a suspended workspace.
 *
 * Deliberately outside `/w/[slug]` so the suspended-workspace guard cannot
 * redirect here in a loop. Membership is still required — a non-member gets a
 * 404, so this page never confirms that an arbitrary workspace exists.
 */
export default async function SuspendedPage(props: PageProps<"/suspended">) {
  await requireUser();

  const searchParams = await props.searchParams;
  const slugParam = searchParams.w;
  const slug = Array.isArray(slugParam) ? slugParam[0] : slugParam;
  if (!slug) notFound();

  const membership = await getMembershipBySlug(slug);
  if (!membership) notFound();

  const suspended = membership.workspace.status === "suspended";

  return (
    <div className="flex min-h-svh items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-xl bg-card p-8 text-center ring-1 ring-foreground/10">
        <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-muted">
          <PauseCircleIcon className="size-5 text-muted-foreground" />
        </div>
        <h1 className="mt-4 text-lg font-semibold">
          {membership.workspace.name} is suspended
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {suspended
            ? "Access to this workspace has been paused by an administrator. Nothing has been deleted — your projects, tasks and files are all still here."
            : "This workspace is active again."}
        </p>

        {suspended && membership.workspace.suspendedReason ? (
          <p className="mt-4 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
            {membership.workspace.suspendedReason}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col gap-2">
          {!suspended ? (
            <Button asChild>
              <Link href={`/w/${slug}`}>Open workspace</Link>
            </Button>
          ) : null}
          <Button variant="outline" asChild>
            <Link href="/">Back to Nutmeg</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
