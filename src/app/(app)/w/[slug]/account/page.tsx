import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { AccountSettings } from "@/components/settings/account-settings";
import { requireMembership } from "@/server/auth-guard";
import { db } from "@/server/db";
import { account } from "@/server/db/schema";

export const metadata: Metadata = { title: "Profile" };

export default async function AccountPage(
  props: PageProps<"/w/[slug]/account">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);

  // People who sign in only with Google or GitHub have no password to change.
  const rows = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.userId, ctx.user.id),
        eq(account.providerId, "credential"),
      ),
    )
    .limit(1);

  return (
    <div className="flex h-svh flex-col">
      <WorkspaceHeader title="Profile" subtitle={ctx.user.email} />
      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl p-4 pb-16">
          <AccountSettings
            name={ctx.user.name}
            email={ctx.user.email}
            hasPassword={rows.length > 0}
          />
        </div>
      </div>
    </div>
  );
}
