import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { WorkspaceActions } from "@/components/admin/workspace-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBytes } from "@/lib/format";
import { requireElevatedAdmin } from "@/server/admin/guard";
import { getWorkspaceDetail } from "@/server/admin/service";

export const dynamic = "force-dynamic";

export default async function AdminWorkspaceDetailPage(
  props: PageProps<"/admin/workspaces/[id]">,
) {
  const { id } = await props.params;
  const admin = await requireElevatedAdmin();

  const detail = await getWorkspaceDetail(admin.id, id);
  if (!detail) notFound();

  const { workspace, members } = detail;
  const percent =
    workspace.storageLimitBytes > 0
      ? (workspace.storageUsedBytes / workspace.storageLimitBytes) * 100
      : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Button variant="ghost" size="sm" className="w-fit" asChild>
          <Link href="/admin/workspaces">
            <ArrowLeftIcon />
            All workspaces
          </Link>
        </Button>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              {workspace.name}
              <Badge
                variant={
                  workspace.status === "suspended" ? "destructive" : "secondary"
                }
              >
                {workspace.status}
              </Badge>
            </h1>
            <p className="font-mono text-xs text-muted-foreground">
              {workspace.slug}
            </p>
          </div>
          <WorkspaceActions
            workspaceId={workspace.id}
            workspaceName={workspace.name}
            status={workspace.status}
          />
        </div>
      </div>

      {workspace.status === "suspended" ? (
        <div className="rounded-xl bg-destructive/10 p-4 text-sm ring-1 ring-destructive/20">
          <p className="font-medium">Suspended</p>
          <p className="mt-1 text-muted-foreground">
            {workspace.suspendedAt
              ? `Since ${workspace.suspendedAt.toLocaleString()}. `
              : ""}
            {workspace.suspendedReason
              ? `Reason shown to members: “${workspace.suspendedReason}”`
              : "No reason recorded."}
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs text-muted-foreground">Owner</p>
          <p className="mt-1 text-sm font-medium">{workspace.ownerName}</p>
          <p className="text-xs text-muted-foreground">
            {workspace.ownerEmail}
          </p>
        </div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs text-muted-foreground">Storage used</p>
          <p className="mt-1 text-sm font-medium tabular-nums">
            {formatBytes(workspace.storageUsedBytes)} of{" "}
            {formatBytes(workspace.storageLimitBytes)}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {percent.toFixed(1)}%
            {workspace.storageReservedBytes > 0
              ? ` · ${formatBytes(workspace.storageReservedBytes)} reserved`
              : ""}
          </p>
        </div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs text-muted-foreground">Created</p>
          <p className="mt-1 text-sm font-medium">
            {workspace.createdAt.toLocaleDateString()}
          </p>
          <p className="text-xs text-muted-foreground">
            {members.length} member{members.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Members ({members.length})</h2>
        <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead className="w-28">Role</TableHead>
                <TableHead className="w-40">Joined</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => (
                <TableRow key={member.userId}>
                  <TableCell className="text-sm font-medium">
                    {member.name}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {member.email}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {member.isOwner ? "owner" : member.role}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {member.joinedAt.toLocaleDateString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">
          This panel can see member names, emails and storage usage only. Task
          content, attachments and file names are not reachable.
        </p>
      </section>
    </div>
  );
}
