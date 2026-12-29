import "server-only";
import { sql } from "drizzle-orm";
import type { MembershipContext } from "@/server/auth-guard";
import { tenantScope, withTenant } from "@/server/db/tenant";

export const REPORT_RANGES = [1, 7, 14, 30] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];

export type WorkloadRow = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: "admin" | "member";
  /** Assigned to them and not yet finished. */
  open: number;
  /** Open and past their deadline. */
  overdue: number;
  completedToday: number;
  completedInRange: number;
  completedAllTime: number;
  /** Completions per day, aligned with `WorkloadReport.days`. */
  daily: number[];
};

export type WorkloadReport = {
  timeZone: string;
  /** Oldest first, `YYYY-MM-DD` in `timeZone`; the last entry is today. */
  days: string[];
  rows: WorkloadRow[];
  unassignedOpen: number;
  totals: {
    open: number;
    overdue: number;
    completedToday: number;
    completedInRange: number;
  };
};

export function normalizeTimeZone(tz: string | undefined | null): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

export function normalizeRange(value: unknown): ReportRange {
  const n = Number(value);
  return (REPORT_RANGES as readonly number[]).includes(n)
    ? (n as ReportRange)
    : 7;
}

/** `YYYY-MM-DD` for `date` as seen in `timeZone`. */
export function dayInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** The last `count` calendar days ending today (oldest first), in `timeZone`. */
export function lastDays(count: number, timeZone: string, now = new Date()) {
  const today = dayInZone(now, timeZone);
  const [y, m, d] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10));
  }
  return out;
}

type Row = Record<string, unknown>;

export async function getWorkloadReport(
  ctx: MembershipContext,
  options: { range: ReportRange; timeZone: string },
): Promise<WorkloadReport> {
  const { range, timeZone } = options;
  const days = lastDays(range, timeZone);
  const today = days[days.length - 1];
  const wsId = ctx.workspace.id;

  const { members, open, completed } = await withTenant(
    tenantScope(ctx),
    async (tx) => {
      const members = (await tx.execute(sql`
        SELECT u.id AS "userId", u.name, u.email, u.image, m.role
        FROM workspace_member m JOIN "user" u ON u.id = m.user_id
        WHERE m.workspace_id = ${wsId}
        ORDER BY m.created_at`)) as unknown as Row[];

      const open = (await tx.execute(sql`
        SELECT t.assignee_id AS "userId",
               count(*)::int AS open,
               count(*) FILTER (WHERE t.deadline IS NOT NULL AND t.deadline < now())::int AS overdue
        FROM task t JOIN status s ON s.id = t.status_id
        WHERE t.workspace_id = ${wsId} AND t.deleted_at IS NULL AND s.category <> 'done'
        GROUP BY t.assignee_id`)) as unknown as Row[];

      const completed = (await tx.execute(sql`
        SELECT t.completed_by AS "userId",
               to_char((t.completed_at AT TIME ZONE ${timeZone})::date, 'YYYY-MM-DD') AS day,
               count(*)::int AS n
        FROM task t
        WHERE t.workspace_id = ${wsId} AND t.deleted_at IS NULL
          AND t.completed_at IS NOT NULL AND t.completed_by IS NOT NULL
        GROUP BY 1, 2`)) as unknown as Row[];

      return { members, open, completed };
    },
  );

  const openBy = new Map(open.map((r) => [r.userId as string | null, r]));
  const dayIndex = new Map(days.map((d, i) => [d, i]));

  const rows: WorkloadRow[] = members.map((m) => {
    const id = m.userId as string;
    const o = openBy.get(id);
    const daily = days.map(() => 0);
    let allTime = 0;
    for (const c of completed) {
      if (c.userId !== id) continue;
      const n = Number(c.n);
      allTime += n;
      const idx = dayIndex.get(c.day as string);
      if (idx !== undefined) daily[idx] += n;
    }
    return {
      userId: id,
      name: m.name as string,
      email: m.email as string,
      image: (m.image as string | null) ?? null,
      role: m.role as "admin" | "member",
      open: Number(o?.open ?? 0),
      overdue: Number(o?.overdue ?? 0),
      completedToday: daily[daily.length - 1],
      completedInRange: daily.reduce((a, b) => a + b, 0),
      completedAllTime: allTime,
      daily,
    };
  });

  const sum = (f: (r: WorkloadRow) => number) =>
    rows.reduce((a, r) => a + f(r), 0);
  void today;

  return {
    timeZone,
    days,
    rows,
    unassignedOpen: Number(openBy.get(null)?.open ?? 0),
    totals: {
      open: sum((r) => r.open),
      overdue: sum((r) => r.overdue),
      completedToday: sum((r) => r.completedToday),
      completedInRange: sum((r) => r.completedInRange),
    },
  };
}
