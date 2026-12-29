import type { Metadata } from "next";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { ImportWizard } from "@/components/bulk/import-wizard";
import { requireMembership } from "@/server/auth-guard";
import { loadBulkData } from "@/server/services/bulk-data";

export const metadata: Metadata = { title: "Import tasks" };

export default async function Page(props: PageProps<"/w/[slug]/import">) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug);
  const data = await loadBulkData(ctx);

  return (
    <div className="flex h-svh flex-col">
      <WorkspaceHeader
        title="Import tasks"
        subtitle="Create many tasks at once from an Excel or CSV file."
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ImportWizard slug={slug} {...data} />
      </div>
    </div>
  );
}
