import type { RichTextDoc } from "./richtext";

/**
 * Rule-based reading of a pasted note into task fields.
 *
 * Deliberately simple and predictable: no network, no model. The result shape
 * is what an AI enhancer could also produce later, so one could wrap this
 * function without touching its callers.
 */

export type CaptureContext = {
  members: { userId: string; name: string }[];
  taskTypes: { id: string; name: string }[];
  /** For relative dates. Defaults to now. */
  now?: Date;
};

export type ParsedCapture = {
  title: string;
  /** Remaining lines, in order. The caller turns these into a document. */
  detailLines: string[];
  taskTypeId: string | null;
  assigneeId: string | null;
  deadline: Date | null;
};

const MAX_TITLE = 200;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

function stripListMarker(line: string): string {
  return line.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, "").trim();
}

function truncateTitle(line: string): { title: string; overflow: boolean } {
  if (line.length <= MAX_TITLE) return { title: line, overflow: false };
  const cut = line.slice(0, MAX_TITLE - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > MAX_TITLE * 0.6 ? cut.slice(0, lastSpace) : cut;
  return { title: `${base.trimEnd()}…`, overflow: true };
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(17, 0, 0, 0);
  return d;
}

/** Parses "today", "tomorrow", "fri", "next monday" or YYYY-MM-DD. */
export function parseDueWord(raw: string, now: Date): Date | null {
  const word = raw
    .trim()
    .toLowerCase()
    .replace(/^next\s+/, "");
  if (word === "today") return endOfDay(now);
  if (word === "tomorrow") {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return endOfDay(d);
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(word);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : endOfDay(d);
  }
  const index = WEEKDAYS.findIndex(
    (day) => day === word || (word.length >= 3 && day.startsWith(word)),
  );
  if (index >= 0) {
    const d = new Date(now);
    let ahead = (index - d.getDay() + 7) % 7;
    if (ahead === 0) ahead = 7;
    d.setDate(d.getDate() + ahead);
    return endOfDay(d);
  }
  return null;
}

function matchMember(
  token: string,
  members: CaptureContext["members"],
): string | null {
  const needle = token.toLowerCase();
  const exact = members.filter((m) => m.name.toLowerCase() === needle);
  if (exact.length === 1) return exact[0].userId;
  const starts = members.filter((m) => {
    const lower = m.name.toLowerCase();
    return (
      lower.startsWith(needle) ||
      lower.split(/\s+/).some((part) => part.startsWith(needle))
    );
  });
  return starts.length === 1 ? starts[0].userId : null;
}

export function parseCapture(
  text: string,
  context: CaptureContext,
): ParsedCapture {
  const now = context.now ?? new Date();
  let assigneeId: string | null = null;
  let deadline: Date | null = null;
  let taskTypeId: string | null = null;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // @name and "due …" tokens, anywhere; removed only when they resolve.
  const cleaned = lines.map((line) => {
    let out = line.replace(
      /(^|\s)@([\p{L}][\p{L}\p{N}._-]*)/gu,
      (m, lead, name) => {
        if (assigneeId) return m;
        const id = matchMember(name, context.members);
        if (!id) return m;
        assigneeId = id;
        return lead;
      },
    );
    out = out.replace(
      /(^|\s)(?:due|by)\s+((?:next\s+)?[a-z]+|\d{4}-\d{2}-\d{2})\b/gi,
      (m, lead, when) => {
        if (deadline) return m;
        const d = parseDueWord(when, now);
        if (!d) return m;
        deadline = d;
        return lead;
      },
    );
    return out.replace(/\s{2,}/g, " ").trim();
  });

  const nonEmpty = cleaned.filter(Boolean);
  let first = nonEmpty[0] ? stripListMarker(nonEmpty[0]) : "";
  const rest = nonEmpty.slice(1);

  // "Bug: checkout fails": a prefix that names a task type.
  const prefix = /^([\p{L}][\p{L} ]{0,30}?)\s*:\s+(.+)$/u.exec(first);
  if (prefix) {
    const name = prefix[1].trim().toLowerCase();
    const type =
      context.taskTypes.find((t) => t.name.toLowerCase() === name) ??
      context.taskTypes.find((t) => t.name.toLowerCase().startsWith(name));
    if (type) {
      taskTypeId = type.id;
      first = prefix[2].trim();
    }
  }

  // Link-only note: use the address as the title.
  if (!first && rest.length === 0) return empty();
  const detailLines = [...rest];
  let titleSource = first;
  if (!titleSource) {
    titleSource = detailLines.shift() ?? "";
  }
  const urlOnly = /^https?:\/\/\S+$/i.test(titleSource);
  if (urlOnly) {
    detailLines.unshift(titleSource);
    try {
      const url = new URL(titleSource);
      titleSource = `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
    } catch {
      // keep as is
    }
  }

  const { title, overflow } = truncateTitle(titleSource);
  if (overflow) detailLines.unshift(titleSource);

  return { title, detailLines, taskTypeId, assigneeId, deadline };

  function empty(): ParsedCapture {
    return { title: "", detailLines: [], taskTypeId, assigneeId, deadline };
  }
}

/** Splits a line into text and link marks so pasted URLs are clickable. */
function lineToInline(line: string): RichTextDoc[] {
  const nodes: RichTextDoc[] = [];
  let last = 0;
  for (const match of line.matchAll(URL_RE)) {
    const index = match.index ?? 0;
    const url = match[0].replace(/[.,;:!?]+$/, "");
    if (index > last)
      nodes.push({ type: "text", text: line.slice(last, index) });
    nodes.push({
      type: "text",
      text: url,
      marks: [{ type: "link", attrs: { href: url } }],
    });
    last = index + url.length;
  }
  if (last < line.length) nodes.push({ type: "text", text: line.slice(last) });
  return nodes;
}

/** A description document from detail lines and uploaded image paths. */
export function buildDescription(
  detailLines: string[],
  imagePaths: string[] = [],
): RichTextDoc | null {
  const content: RichTextDoc[] = [];
  for (const line of detailLines) {
    const inline = lineToInline(line);
    if (inline.length) content.push({ type: "paragraph", content: inline });
  }
  for (const src of imagePaths) {
    content.push({ type: "image", attrs: { src } });
  }
  return content.length ? { type: "doc", content } : null;
}
