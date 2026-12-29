import { BackupsPanel } from "@/components/admin/backups-panel";
import { requireElevatedAdmin } from "@/server/admin/guard";
import { getBackupStatus } from "@/server/admin/backups";
import { getStorageHealth } from "@/server/admin/service";

export const dynamic = "force-dynamic";

export default async function AdminBackupsPage() {
  const admin = await requireElevatedAdmin();
  const [status, health] = await Promise.all([
    getBackupStatus(),
    getStorageHealth(admin.id),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">Backups</h1>
        <p className="text-sm text-muted-foreground">
          Database backups for the whole instance: every workspace, member,
          project, task and comment. Uploaded files are not included.
        </p>
      </div>
      <BackupsPanel
        status={{
          ...status,
          files: status.files.map((f) => ({
            ...f,
            createdAt: f.createdAt.toISOString(),
          })),
        }}
        filesWhere={
          health.kind === "local"
            ? { kind: "local", path: health.localHostPath }
            : health.kind === "s3"
              ? { kind: "bucket", bucket: health.bucket }
              : { kind: "none" }
        }
      />
    </div>
  );
}
