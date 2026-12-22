import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { listWorkspaces, type WorkspaceSort } from "@/server/admin/service";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

const SORTS: { value: WorkspaceSort; label: string }[] = [
  { value: "usage", label: "Storage used" },
  { value: "members", label: "Members" },
  { value: "recent", label: "Newest" },
];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminWorkspacesPage(
  props: PageProps<"/admin/workspaces">,
) {
  const admin = await requireElevatedAdmin();
  const searchParams = await props.searchParams;

  const search = first(searchParams.q) ?? "";
  const sortParam = first(searchParams.sort);
  const sort: WorkspaceSort = (
    ["usage", "members", "recent"] as WorkspaceSort[]
  ).includes(sortParam as WorkspaceSort)
    ? (sortParam as WorkspaceSort)
    : "usage";
  const page = Math.max(1, Number(first(searchParams.page) ?? "1") || 1);

  const { rows, total } = await listWorkspaces(admin.id, {
    search,
    sort,
    page,
    pageSize: PAGE_SIZE,
  });

  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function pageHref(target: number) {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (sort !== "usage") params.set("sort", sort);
    if (target > 1) params.set("page", String(target));
    const qs = params.toString();
    return qs ? `/admin/workspaces?${qs}` : "/admin/workspaces";
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Workspaces</h1>
          <p className="text-sm text-muted-foreground">
            {total} workspace{total === 1 ? "" : "s"}. Storage figures come from
            each workspace&apos;s counters — no files are read.
          </p>
        </div>
        <form className="flex items-center gap-2" method="get">
          {sort !== "usage" ? (
            <input type="hidden" name="sort" value={sort} />
          ) : null}
          <Input
            name="q"
            defaultValue={search}
            placeholder="Search name, slug, owner…"
            className="w-64"
          />
          <Button type="submit" variant="outline" size="sm">
            Search
          </Button>
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Sort by</span>
        {SORTS.map((option) => (
          <Link
            key={option.value}
            href={`/admin/workspaces?${new URLSearchParams({
              ...(search ? { q: search } : {}),
              sort: option.value,
            }).toString()}`}
            className={
              option.value === sort
                ? "rounded-md bg-muted px-2 py-1 font-medium"
                : "rounded-md px-2 py-1 text-muted-foreground hover:text-foreground"
            }
          >
            {option.label}
          </Link>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Workspace</TableHead>
              <TableHead className="w-56">Owner</TableHead>
              <TableHead className="w-20">Members</TableHead>
              <TableHead className="w-44">Storage</TableHead>
              <TableHead className="w-24">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="h-24 text-center text-muted-foreground"
                >
                  No workspaces match.
                </TableCell>
              </TableRow>
            ) : null}
            {rows.map((row) => {
              const percent =
                row.storageLimitBytes > 0
                  ? (row.storageUsedBytes / row.storageLimitBytes) * 100
                  : 0;
              return (
                <TableRow key={row.id}>
                  <TableCell className="max-w-0">
                    <Link
                      href={`/admin/workspaces/${row.id}`}
                      className="truncate font-medium underline-offset-4 hover:underline"
                    >
                      {row.name}
                    </Link>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {row.slug}
                    </p>
                  </TableCell>
                  <TableCell className="max-w-0">
                    <p className="truncate text-sm">{row.ownerName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.ownerEmail}
                    </p>
                  </TableCell>
                  <TableCell className="text-sm tabular-nums">
                    {row.memberCount}
                  </TableCell>
                  <TableCell>
                    <p className="text-sm tabular-nums">
                      {formatBytes(row.storageUsedBytes)}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {percent.toFixed(1)}% of{" "}
                      {formatBytes(row.storageLimitBytes)}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        row.status === "suspended" ? "destructive" : "secondary"
                      }
                    >
                      {row.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {lastPage > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {page} of {lastPage}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={pageHref(page - 1)}>Previous</Link>
              </Button>
            ) : null}
            {page < lastPage ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={pageHref(page + 1)}>Next</Link>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
