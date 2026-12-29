import type { Metadata } from "next";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { ExpressEntry } from "@/components/bulk/express-entry";
import { requireMembership } from "@/server/auth-guard";
import { loadBulkData } from "@/server/services/bulk-data";

export const metadata: Metadata = { title: "Express entry" };

export default async function Page(props: PageProps<"/w/[slug]/express">) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);
  const data = await loadBulkData(ctx);

  return (
    <div className="flex h-svh flex-col">
      <WorkspaceHeader
        title="Express entry"
        subtitle="Add many tasks fast. Paste screenshots, links and notes, one task at a time."
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ExpressEntry slug={slug} {...data} />
      </div>
    </div>
  );
}
