import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { WorkspaceHeader } from "@/components/app/workspace-header";
import { TzSync } from "@/components/report/tz-sync";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { requireMembership } from "@/server/auth-guard";
import {
  getWorkloadReport,
  normalizeRange,
  normalizeTimeZone,
  REPORT_RANGES,
} from "@/server/services/reports";

export const metadata: Metadata = { title: "Team report" };

const RANGE_LABEL: Record<number, string> = {
  1: "Today",
  7: "7 days",
  14: "14 days",
  30: "30 days",
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function shortDay(day: string) {
  const [, m, d] = day.split("-").map(Number);
  return `${d}/${m}`;
}

export default async function ReportPage(props: PageProps<"/w/[slug]/report">) {
  const { slug } = await props.params;
  const sp = await props.searchParams;
  const ctx = await requireMembership(slug, "admin");

  const range = normalizeRange(
    Array.isArray(sp.range) ? sp.range[0] : sp.range,
  );
  const tzParam = Array.isArray(sp.tz) ? sp.tz[0] : sp.tz;
  const timeZone = normalizeTimeZone(tzParam);
  const report = await getWorkloadReport(ctx, { range, timeZone });

  const withTz = (r: number) =>
    `/w/${slug}/report?range=${r}${tzParam ? `&tz=${encodeURIComponent(tzParam)}` : ""}`;
  const rangeLabel = range === 1 ? "today" : `the last ${range} days`;
  const maxDaily = Math.max(1, ...report.rows.flatMap((r) => r.daily));

  return (
    <div className="flex min-h-svh flex-col">
      <Suspense>
        <TzSync current={timeZone} />
      </Suspense>
      <WorkspaceHeader
        title="Team report"
        subtitle="Workload and completed work for each member"
      />

      <div className="mx-auto w-full max-w-5xl flex-1 space-y-6 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm">
            {REPORT_RANGES.map((r) => (
              <Link
                key={r}
                href={withTz(r)}
                className={cn(
                  "rounded-md px-3 py-1 font-medium text-muted-foreground transition-colors hover:text-foreground",
                  r === range && "bg-background text-foreground shadow-sm",
                )}
              >
                {RANGE_LABEL[r]}
              </Link>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Days are counted in your time zone ({timeZone}).
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          {[
            ["Open tasks", report.totals.open],
            ["Overdue", report.totals.overdue],
            ["Completed today", report.totals.completedToday],
            [`Completed, ${rangeLabel}`, report.totals.completedInRange],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border bg-card p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {value}
              </p>
            </div>
          ))}
        </div>

        <section className="overflow-hidden rounded-xl border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Member</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Assigned (open)
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Overdue
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Done today
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Done, {rangeLabel}
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    Done, all time
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {report.rows.map((r) => (
                  <tr key={r.userId}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar className="size-7">
                          {r.image ? (
                            <AvatarImage src={r.image} alt="" />
                          ) : null}
                          <AvatarFallback className="text-[10px]">
                            {initials(r.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{r.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {r.role === "admin" ? "Admin" : "Member"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {r.open}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {r.overdue > 0 ? (
                        <Badge variant="destructive">{r.overdue}</Badge>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {r.completedToday}
                    </td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums">
                      {r.completedInRange}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                      {r.completedAllTime}
                    </td>
                  </tr>
                ))}
                <tr className="bg-muted/20 text-muted-foreground">
                  <td className="px-4 py-3">Unassigned</td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {report.unassignedOpen}
                  </td>
                  <td colSpan={4} />
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {range > 1 ? (
          <section>
            <h2 className="mb-2 text-sm font-semibold">Completed per day</h2>
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="sticky left-0 bg-muted/40 px-4 py-2 text-left font-medium">
                      Member
                    </th>
                    {report.days.map((d) => (
                      <th
                        key={d}
                        className="px-2 py-2 text-center font-medium tabular-nums"
                      >
                        {shortDay(d)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {report.rows.map((r) => (
                    <tr key={r.userId}>
                      <td className="sticky left-0 bg-card px-4 py-2 font-medium">
                        {r.name}
                      </td>
                      {r.daily.map((n, i) => (
                        <td key={i} className="px-1 py-1.5 text-center">
                          <span
                            className={cn(
                              "inline-flex h-7 min-w-7 items-center justify-center rounded-md tabular-nums",
                              n === 0
                                ? "text-muted-foreground/50"
                                : "bg-primary/15 font-medium text-foreground",
                            )}
                            style={
                              n > 0
                                ? {
                                    backgroundColor: `color-mix(in srgb, var(--primary) ${Math.round(15 + (n / maxDaily) * 55)}%, transparent)`,
                                  }
                                : undefined
                            }
                          >
                            {n}
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <p className="text-xs text-muted-foreground">
          A task counts as completed on the day it moved into a Done status, and
          is credited to whoever was assigned at that moment. Tasks finished
          before this report existed use their last update as the date. Tasks
          finished while unassigned are not credited to anyone.
        </p>
      </div>
    </div>
  );
}
