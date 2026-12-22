import Link from "next/link";
import { MfaEnrolment } from "@/components/admin/mfa-enrolment";
import { Button } from "@/components/ui/button";
import { hasMfaEnabled, requirePlatformAdmin } from "@/server/admin/guard";

export const dynamic = "force-dynamic";

export default async function AdminSecurityPage() {
  const admin = await requirePlatformAdmin();
  const enrolled = await hasMfaEnabled(admin.id);

  return (
    <div className="flex min-h-svh items-center justify-center px-6 py-12">
      {enrolled ? (
        <div className="flex w-full max-w-sm flex-col gap-4">
          <h1 className="text-xl font-semibold tracking-tight">
            Two-factor is enabled
          </h1>
          <p className="text-sm text-muted-foreground">
            Your operator account is protected with an authenticator app.
          </p>
          <Button asChild>
            <Link href="/admin">Continue to the panel</Link>
          </Button>
        </div>
      ) : (
        <MfaEnrolment />
      )}
    </div>
  );
}
