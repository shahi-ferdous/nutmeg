import { TaskTypesSettings } from "@/components/settings/task-types-settings";
import { requireMembership } from "@/server/auth-guard";
import { listTaskTypes } from "@/server/services/task-types";

export default async function TaskTypesSettingsPage(
  props: PageProps<"/w/[slug]/settings/task-types">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug, "admin");
  const taskTypes = await listTaskTypes(ctx);

  return (
    <TaskTypesSettings
      slug={slug}
      taskTypes={taskTypes.map((type) => ({
        id: type.id,
        name: type.name,
        color: type.color,
      }))}
    />
  );
}
