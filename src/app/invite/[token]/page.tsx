import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AcceptInviteButton } from "@/components/invites/accept-invite-button";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth-guard";
import { previewInvitation } from "@/server/services/invites";

export const metadata: Metadata = { title: "Workspace invitation" };

export default async function InvitePage(props: PageProps<"/invite/[token]">) {
  const { token } = await props.params;
  const user = await getCurrentUser();
  if (!user) {
    // New people create an account first, then land back here to join. The
    // invite address travels in `next` so they never end up in onboarding.
    redirect(
      `/sign-up?invite=1&next=${encodeURIComponent(`/invite/${token}`)}`,
    );
  }
  const preview = await previewInvitation(user.id, token);

  return (
    <div className="flex min-h-svh items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-xl bg-card p-8 ring-1 ring-foreground/10">
        {preview.status === "invalid" ? (
          <>
            <h1 className="text-lg font-semibold">Invitation unavailable</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This invitation link is invalid, has expired, or has already been
              used. Ask an admin of the workspace to send you a new one.
            </p>
            <Button variant="outline" className="mt-6 w-full" asChild>
              <Link href="/">Back to Nutmeg</Link>
            </Button>
          </>
        ) : preview.status === "suspended" ? (
          <>
            <h1 className="text-lg font-semibold">
              {preview.workspaceName} is unavailable
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This workspace has been suspended, so it isn&apos;t accepting new
              members right now. Your invitation is still valid — try again
              later, or contact the workspace owner.
            </p>
            <Button variant="outline" className="mt-6 w-full" asChild>
              <Link href="/">Back to Nutmeg</Link>
            </Button>
          </>
        ) : (
          <>
            <h1 className="text-lg font-semibold">
              Join {preview.workspaceName}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              You&apos;ve been invited to join{" "}
              <span className="font-medium text-foreground">
                {preview.workspaceName}
              </span>{" "}
              as {preview.role === "admin" ? "an admin" : "a member"}.
            </p>
            <div className="mt-6">
              {preview.alreadyMember ? (
                <Button className="w-full" asChild>
                  <Link href={`/w/${preview.workspaceSlug}`}>
                    Open workspace
                  </Link>
                </Button>
              ) : (
                <AcceptInviteButton token={token} />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
