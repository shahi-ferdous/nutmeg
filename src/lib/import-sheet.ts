import { buildDescription } from "./capture";
import type { RichTextDoc } from "./richtext";

/** Pure helpers for the spreadsheet import wizard (no I/O, unit-tested). */

export const IMPORT_FIELDS = [
  "title",
  "description",
  "type",
  "assignee",
  "status",
  "due",
  "link",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export type ColumnMapping = Record<ImportField, number | null>;

export const FIELD_LABELS: Record<ImportField, string> = {
  title: "Title",
  description: "Description",
  type: "Type",
  assignee: "Assignee",
  status: "Status",
  due: "Due date",
  link: "Link / URL",
};

export const MAX_IMPORT_ROWS = 1000;

const HEADER_ALIASES: Record<ImportField, string[]> = {
  title: ["title", "summary", "task", "name", "subject", "issue"],
  description: [
    "description",
    "details",
    "detail",
    "steps",
    "notes",
    "body",
    "expected",
  ],
  type: ["type", "kind", "category"],
  assignee: ["assignee", "assigned to", "owner", "assigned"],
  status: ["status", "state", "column"],
  due: ["due", "due date", "deadline", "target date"],
  link: ["link", "url", "links", "ticket", "reference"],
};

export function autoMapColumns(headers: string[]): ColumnMapping {
  const mapping = Object.fromEntries(
    IMPORT_FIELDS.map((f) => [f, null]),
  ) as ColumnMapping;
  const used = new Set<number>();
  const normal = headers.map((h) => h.trim().toLowerCase());
  for (const field of IMPORT_FIELDS) {
    const index = normal.findIndex(
      (h, i) => !used.has(i) && HEADER_ALIASES[field].includes(h),
    );
    if (index >= 0) {
      mapping[field] = index;
      used.add(index);
    }
  }
  return mapping;
}

/** Cell values from the parsers to display strings. Dates become YYYY-MM-DD. */
export function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).trim();
}

export function parseDueCell(raw: string): Date | null {
  const text = raw.trim();
  if (!text) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 17);
    return d.getMonth() === Number(iso[2]) - 1 ? d : null;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(17, 0, 0, 0);
  return parsed;
}

export type ImportContext = {
  members: { userId: string; name: string; email?: string | null }[];
  taskTypes: { id: string; name: string }[];
  statuses: { id: string; name: string }[];
  defaults: {
    statusId: string;
    assigneeId: string | null;
    taskTypeId: string | null;
  };
};

export type PreviewItem = {
  title: string;
  description: RichTextDoc | null;
  taskTypeId: string | null;
  assigneeId: string | null;
  statusId: string;
  deadline: string | null; // ISO
};

export type PreviewRow = {
  /** 1-based, as seen in the spreadsheet (header is row 1). */
  rowNumber: number;
  item: PreviewItem | null;
  warnings: string[];
  error: string | null;
  source: string[];
};

export function mapRows(
  rows: string[][],
  mapping: ColumnMapping,
  ctx: ImportContext,
): PreviewRow[] {
  const get = (row: string[], field: ImportField): string => {
    const index = mapping[field];
    return index === null ? "" : (row[index] ?? "").trim();
  };

  return rows.map((row, i) => {
    const warnings: string[] = [];
    const rowNumber = i + 2;
    const title = get(row, "title");
    if (!row.some((c) => c.trim())) {
      return {
        rowNumber,
        item: null,
        warnings,
        error: "Empty row",
        source: row,
      };
    }
    if (!title) {
      return {
        rowNumber,
        item: null,
        warnings,
        error: "Missing title",
        source: row,
      };
    }
    if (title.length > 200)
      warnings.push("Title is over 200 characters and will be shortened");

    let taskTypeId = ctx.defaults.taskTypeId;
    const typeText = get(row, "type");
    if (typeText) {
      const t = ctx.taskTypes.find(
        (x) => x.name.toLowerCase() === typeText.toLowerCase(),
      );
      if (t) taskTypeId = t.id;
      else warnings.push(`Unknown type "${typeText}", using the default`);
    }

    let assigneeId = ctx.defaults.assigneeId;
    const who = get(row, "assignee");
    if (who) {
      const needle = who.toLowerCase();
      const m = ctx.members.find(
        (x) =>
          x.name.toLowerCase() === needle || x.email?.toLowerCase() === needle,
      );
      if (m) assigneeId = m.userId;
      else warnings.push(`Unknown assignee "${who}", using the default`);
    }

    let statusId = ctx.defaults.statusId;
    const statusText = get(row, "status");
    if (statusText) {
      const s = ctx.statuses.find(
        (x) => x.name.toLowerCase() === statusText.toLowerCase(),
      );
      if (s) statusId = s.id;
      else warnings.push(`Unknown status "${statusText}", using the default`);
    }

    let deadline: string | null = null;
    const dueText = get(row, "due");
    if (dueText) {
      const d = parseDueCell(dueText);
      if (d) deadline = d.toISOString();
      else warnings.push(`Could not read the date "${dueText}"`);
    }

    const lines = [
      ...get(row, "description")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      ...get(row, "link")
        .split(/[\s,;]+/)
        .filter(Boolean),
    ];

    return {
      rowNumber,
      item: {
        title: title.length > 200 ? `${title.slice(0, 199)}…` : title,
        description: buildDescription(lines),
        taskTypeId,
        assigneeId,
        statusId,
        deadline,
      },
      warnings,
      error: null,
      source: row,
    };
  });
}

/** CSV text for rows that failed, so they can be fixed and re-imported. */
export function failedRowsCsv(headers: string[], rows: string[][]): string {
  const esc = (v: string) =>
    /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  return [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

export const TEMPLATE_CSV =
  "Title,Description,Type,Assignee,Status,Due date,Link\n" +
  'Login button does nothing,"Steps: open /login, click Sign in",Bug,,To do,2026-02-01,https://example.com/ticket/1\n';
