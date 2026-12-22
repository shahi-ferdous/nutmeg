import Link from "next/link";
import { StorageHealthCard } from "@/components/admin/storage-health-card";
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
import {
  getPlatformTotals,
  getStorageHealth,
  listRecentActions,
} from "@/server/admin/service";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  const admin = await requireElevatedAdmin();

  const [totals, health, actions] = await Promise.all([
    getPlatformTotals(admin.id),
    getStorageHealth(admin.id),
    listRecentActions(admin.id, 15),
  ]);

  const cards = [
    { label: "Workspaces", value: String(totals.workspaces) },
    { label: "Suspended", value: String(totals.suspended) },
    { label: "Members", value: String(totals.members) },
    {
      label: "Storage used",
      value: `${formatBytes(totals.storageUsedBytes)} / ${formatBytes(totals.storageLimitBytes)}`,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-muted-foreground">
          Cross-workspace totals. File contents, tasks and projects are not
          reachable from this panel.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"
          >
            <p className="text-xs text-muted-foreground">{card.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <StorageHealthCard health={health} />

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">Recent operator actions</h2>
          <Link
            href="/admin/workspaces"
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            All workspaces
          </Link>
        </div>
        <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-56">When</TableHead>
                <TableHead className="w-48">Action</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Target</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {actions.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="h-20 text-center text-muted-foreground"
                  >
                    No operator actions recorded yet.
                  </TableCell>
                </TableRow>
              ) : null}
              {actions.map((action) => (
                <TableRow key={action.id}>
                  <TableCell className="text-sm text-muted-foreground">
                    {action.createdAt.toLocaleString()}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {action.action}
                  </TableCell>
                  <TableCell className="text-sm">
                    {action.actorEmail ?? "—"}
                  </TableCell>
                  <TableCell className="truncate font-mono text-xs text-muted-foreground">
                    {action.targetId ?? "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
