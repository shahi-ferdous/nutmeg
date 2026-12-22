import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/server/admin/guard";

/**
 * Base admin layout.
 *
 * Only establishes that the caller is a platform admin — a signed-in non-admin
 * gets a 404 (never 403), so the panel's existence is not confirmed. Elevation
 * and MFA are enforced by the `(gated)` layout below, which deliberately does
 * not wrap `/admin/unlock` or `/admin/security`.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Nutmeg operator",
  robots: { index: false, follow: false },
};

export default async function AdminLayout(props: LayoutProps<"/admin">) {
  await requirePlatformAdmin();

  return <div className="min-h-svh bg-background">{props.children}</div>;
}
