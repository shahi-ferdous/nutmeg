import { AdminNav } from "@/components/admin/admin-nav";
import { AdminUserMenu } from "@/components/admin/admin-user-menu";
import { requireElevatedAdmin, requireMfaEnrolled } from "@/server/admin/guard";

/**
 * Everything behind the panel itself: MFA enrolled and recently
 * re-authenticated. `/admin/unlock` and `/admin/security` live outside this
 * group so they cannot redirect into each other.
 */
export const dynamic = "force-dynamic";

export default async function GatedAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requireElevatedAdmin();
  await requireMfaEnrolled(admin);

  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b border-border/60 bg-background">
        <div className="flex h-14 items-center gap-4 px-6">
          <span className="text-sm font-semibold tracking-tight">
            Nutmeg operator
          </span>
          <AdminNav />
          <div className="ml-auto">
            <AdminUserMenu email={admin.email} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-6">{children}</main>
    </div>
  );
}
