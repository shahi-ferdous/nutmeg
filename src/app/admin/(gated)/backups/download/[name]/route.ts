import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { requireElevatedAdmin } from "@/server/admin/guard";
import { recordAdminAction } from "@/server/admin/audit";
import { backupPath, isBackupName } from "@/server/admin/backups";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Streams one database backup to an elevated platform admin.
 *
 * A backup contains every workspace's data, so this is gated exactly like the
 * rest of the panel (admin role, 2FA, password re-entry) and each download is
 * written to the audit log.
 */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/admin/backups/download/[name]">,
) {
  const admin = await requireElevatedAdmin();
  const { name } = await ctx.params;
  if (!isBackupName(name)) return new Response("Not found", { status: 404 });
  if (!rateLimit(`admin-backup-dl:${admin.id}`, 10, 60_000)) {
    return new Response("Too many downloads", { status: 429 });
  }

  const file = backupPath(name);
  const info = await stat(file).catch(() => null);
  if (!info) return new Response("Not found", { status: 404 });

  await recordAdminAction({
    actorId: admin.id,
    action: "backup.download",
    targetType: "backup",
    targetId: name,
  });

  return new Response(
    Readable.toWeb(createReadStream(file)) as ReadableStream,
    {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Length": String(info.size),
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
