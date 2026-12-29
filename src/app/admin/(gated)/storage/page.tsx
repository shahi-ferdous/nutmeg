import { StorageConfigForm } from "@/components/admin/storage-config-form";
import { requireElevatedAdmin } from "@/server/admin/guard";
import { getSavedStorageView } from "@/server/admin/storage-config";
import { getStorageHealth } from "@/server/admin/service";
import { env } from "@/server/env";
import { freeSpaceBytes } from "@/server/storage/local";

export const dynamic = "force-dynamic";

export default async function AdminStoragePage() {
  const admin = await requireElevatedAdmin();
  const [saved, health] = await Promise.all([
    getSavedStorageView(admin.id),
    getStorageHealth(admin.id),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">Storage</h1>
        <p className="text-sm text-muted-foreground">
          Where uploaded images and attachments are kept, for every workspace on
          this instance. Any S3-compatible service works.
        </p>
      </div>
      <StorageConfigForm
        saved={saved}
        source={health.source}
        problem={health.problem}
        appUrl={env.NEXT_PUBLIC_APP_URL}
        localInfo={{
          dir: env.LOCAL_STORAGE_DIR,
          hostPath: env.LOCAL_STORAGE_HOST_PATH ?? null,
          freeBytes: await freeSpaceBytes(env.LOCAL_STORAGE_DIR),
        }}
      />
    </div>
  );
}
