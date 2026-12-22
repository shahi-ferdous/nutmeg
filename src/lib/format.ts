import {
  differenceInCalendarDays,
  format,
  isPast,
  isToday,
  isTomorrow,
} from "date-fns";

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

export type DeadlineTone = "overdue" | "today" | "soon" | "normal";

export function deadlineTone(deadline: Date | string | null): DeadlineTone {
  if (!deadline) return "normal";
  const date = new Date(deadline);
  if (isToday(date)) return "today";
  if (isPast(date)) return "overdue";
  const days = differenceInCalendarDays(date, new Date());
  if (days <= 2) return "soon";
  return "normal";
}

export function formatDeadline(deadline: Date | string | null): string {
  if (!deadline) return "";
  const date = new Date(deadline);
  if (isToday(date)) return "Today";
  if (isTomorrow(date)) return "Tomorrow";
  const days = differenceInCalendarDays(date, new Date());
  if (days > 0 && days < 7) return format(date, "EEEE");
  return format(date, "d MMM");
}

export function formatDateTime(value: Date | string): string {
  return format(new Date(value), "d MMM yyyy, HH:mm");
}

export function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}
