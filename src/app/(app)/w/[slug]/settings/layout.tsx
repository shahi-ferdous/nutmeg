import { WorkspaceHeader } from "@/components/app/workspace-header";
import { SettingsNav } from "@/components/settings/settings-nav";
import { requireMembership } from "@/server/auth-guard";

const NAV_ITEMS = [
  { href: "members", label: "Members" },
  { href: "projects", label: "Projects & statuses" },
  { href: "task-types", label: "Task types" },
  { href: "storage", label: "Storage" },
  { href: "integrations", label: "Integrations" },
];

export default async function SettingsLayout(
  props: LayoutProps<"/w/[slug]/settings">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug, "admin");

  return (
    <div className="flex h-svh flex-col">
      <WorkspaceHeader
        title="Workspace settings"
        subtitle={ctx.workspace.name}
      />
      <SettingsNav slug={slug} items={NAV_ITEMS} />
      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl p-4 pb-16">
          {props.children}
        </div>
      </div>
    </div>
  );
}
