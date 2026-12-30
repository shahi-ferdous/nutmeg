/**
 * Board and list filters. Within a group the choices are alternatives (Bug or
 * Feature); across groups they all apply (a Bug *and* assigned to Maya).
 */

/** Stands for "no type" in the type filter. */
export const NO_TYPE = "none";
/** Stands for "nobody" in the assignee filter. */
export const UNASSIGNED = "unassigned";

export type TaskFilter = { types: string[]; assignees: string[] };

export const EMPTY_FILTER: TaskFilter = { types: [], assignees: [] };

type Filterable = {
  taskType: { id: string } | null;
  assignee: { id: string } | null;
};

export function isFilterActive(filter: TaskFilter): boolean {
  return filter.types.length > 0 || filter.assignees.length > 0;
}

export function matchesFilter(task: Filterable, filter: TaskFilter): boolean {
  if (filter.types.length > 0) {
    const key = task.taskType?.id ?? NO_TYPE;
    if (!filter.types.includes(key)) return false;
  }
  if (filter.assignees.length > 0) {
    const key = task.assignee?.id ?? UNASSIGNED;
    if (!filter.assignees.includes(key)) return false;
  }
  return true;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

function parseList(value: string | string[] | undefined | null): string[] {
  const raw = Array.isArray(value) ? value.join(",") : (value ?? "");
  return [...new Set(raw.split(",").map((part) => part.trim()))]
    .filter((part) => ID.test(part))
    .slice(0, 50);
}

/** Reads `?type=a,b&assignee=c` (as the page receives it). */
export function parseFilter(params: {
  type?: string | string[];
  assignee?: string | string[];
}): TaskFilter {
  return {
    types: parseList(params.type),
    assignees: parseList(params.assignee),
  };
}

/** Writes the filter into URL search params, removing empty groups. */
export function writeFilter(params: URLSearchParams, filter: TaskFilter) {
  if (filter.types.length > 0) params.set("type", filter.types.join(","));
  else params.delete("type");
  if (filter.assignees.length > 0) {
    params.set("assignee", filter.assignees.join(","));
  } else params.delete("assignee");
}

/** Manual is the drag order; the others order each column by date added. */
export type TaskSort = "manual" | "newest" | "oldest";

export function parseSort(value: unknown): TaskSort {
  return value === "newest" || value === "oldest" ? value : "manual";
}
