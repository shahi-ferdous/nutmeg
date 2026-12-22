import { StorageSettings } from "@/components/settings/storage-settings";
import { requireMembership } from "@/server/auth-guard";
import { getStorageUsage, listAttachments } from "@/server/services/storage";

export default async function StorageSettingsPage(
  props: PageProps<"/w/[slug]/settings/storage">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug, "admin");

  const [usage, files] = await Promise.all([
    getStorageUsage(ctx),
    listAttachments(ctx, { sort: "size" }),
  ]);

  return (
    <StorageSettings
      slug={slug}
      usedBytes={usage.usedBytes}
      reservedBytes={usage.reservedBytes}
      limitBytes={usage.limitBytes}
      fileCount={usage.fileCount}
      files={files.map((file) => ({
        id: file.id,
        filename: file.filename,
        extension: file.extension,
        sizeBytes: file.sizeBytes,
        width: file.width,
        height: file.height,
        status: file.status,
        createdAt: file.createdAt.toISOString(),
        projectName: file.projectName,
        taskTitle: file.taskTitle,
        uploaderName: file.uploaderName,
      }))}
    />
  );
}
