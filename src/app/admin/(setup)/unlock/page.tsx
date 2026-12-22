import { redirect } from "next/navigation";
import { UnlockForm } from "@/components/admin/unlock-form";
import { isElevated } from "@/server/admin/elevation";
import { requirePlatformAdmin } from "@/server/admin/guard";

export const dynamic = "force-dynamic";

export default async function AdminUnlockPage() {
  const admin = await requirePlatformAdmin();
  if (await isElevated(admin.id)) redirect("/admin");

  return (
    <div className="flex min-h-svh items-center justify-center px-6">
      <UnlockForm email={admin.email} />
    </div>
  );
}
