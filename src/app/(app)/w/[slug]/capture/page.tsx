import type { Metadata } from "next";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { QuickCapture } from "@/components/bulk/quick-capture";
import { requireMembership } from "@/server/auth-guard";
import { loadBulkData } from "@/server/services/bulk-data";

export const metadata: Metadata = { title: "Quick capture" };

export default async function Page(props: PageProps<"/w/[slug]/capture">) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);
  const data = await loadBulkData(ctx);

  return (
    <div className="flex h-svh flex-col">
      <WorkspaceHeader
        title="Quick capture"
        subtitle="Paste screenshots, links and notes. Each message becomes one task."
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <QuickCapture slug={slug} {...data} />
      </div>
    </div>
  );
}
