import "server-only";
import { z } from "zod";
import { markdownToDoc } from "@/lib/markdown";
import { parseDueWord } from "@/lib/capture";
import type { MembershipContext } from "@/server/auth-guard";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { auditLog } from "@/server/db/schema";
import { env } from "@/server/env";
import { UserError } from "@/server/errors";
import { addComment } from "@/server/services/comments";
import { listMembers } from "@/server/services/members";
import { listBoards } from "@/server/services/boards";
import { listProjects, listStatuses } from "@/server/services/projects";
import { listTaskTypes } from "@/server/services/task-types";
import {
  MAX_BATCH_TASKS,
  createTask,
  createTasks,
  getTaskDetail,
  searchTasks,
  updateTask,
} from "@/server/services/tasks";

/**
 * The tools other AI tools can call. Everything runs through the same service
 * layer as the web app, as the token's creator inside one workspace, so
 * permissions and row-level security apply unchanged.
 *
 * Arguments use names, not ids ("project": "Website redesign"), because models
 * rarely have ids to hand. Ambiguity is reported, never guessed.
 */

export type ToolCall = {
  ctx: MembershipContext;
  scope: "read" | "write";
  tokenName: string;
};

type Tool = {
  name: string;
  description: string;
  write: boolean;
  inputSchema: Record<string, unknown>;
  run: (call: ToolCall, args: unknown) => Promise<string>;
};

const MAX_BATCH = Math.min(50, MAX_BATCH_TASKS);

/* ── resolution by name ───────────────────────────────────────────────────── */

function pick<T>(
  label: string,
  needle: string,
  items: T[],
  names: (item: T) => string[],
): T {
  const n = needle.trim().toLowerCase();
  const exact = items.filter((i) =>
    names(i).some((x) => x.toLowerCase() === n),
  );
  if (exact.length === 1) return exact[0];
  const partial = exact.length
    ? exact
    : items.filter((i) => names(i).some((x) => x.toLowerCase().includes(n)));
  if (partial.length === 1) return partial[0];
  const options = items.map((i) => `"${names(i)[0]}"`).join(", ");
  if (partial.length > 1) {
    throw new UserError(
      `"${needle}" matches several ${label}s: ${partial.map((i) => `"${names(i)[0]}"`).join(", ")}. Use the full name.`,
    );
  }
  throw new UserError(
    `No ${label} named "${needle}". Available: ${options || "none"}.`,
  );
}

async function resolveProject(ctx: MembershipContext, name: string) {
  const projects = await listProjects(ctx);
  const found = pick("project", name, projects, (p) => [p.name]);
  const statuses = await listStatuses(ctx, found.id);
  if (statuses.length === 0)
    throw new UserError("That project has no statuses.");
  return { project: found, statuses };
}

/** A board of the project by name; undefined (the first board) when not given. */
async function resolveBoard(
  ctx: MembershipContext,
  projectId: string,
  name: string | undefined,
): Promise<string | undefined> {
  if (!name) return undefined;
  const boards = await listBoards(ctx, projectId);
  return pick("board", name, boards, (b) => [b.name]).id;
}

const boardFieldSchema = {
  type: "string",
  description:
    "Board name within the project, e.g. a module; defaults to the first board.",
};

function parseDue(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || /^(none|null|clear)$/i.test(value.trim())) return null;
  const date = parseDueWord(value, new Date());
  if (date) return date;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new UserError(`Could not read the date "${value}". Use YYYY-MM-DD.`);
  }
  return parsed;
}

function taskUrl(ctx: MembershipContext, projectId: string, taskId: string) {
  const base = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return `${base}/w/${ctx.workspace.slug}/p/${projectId}?task=${taskId}`;
}

async function audit(
  call: ToolCall,
  action: string,
  entityId: string | null,
  extra: Record<string, unknown> = {},
) {
  await withTenant(tenantScope(call.ctx), (tx) =>
    tx.insert(auditLog).values({
      workspaceId: call.ctx.workspace.id,
      actorId: call.ctx.user.id,
      action,
      entityType: "task",
      entityId,
      metadata: { via: `mcp:${call.tokenName}`, ...extra },
    }),
  );
}

/* ── tools ────────────────────────────────────────────────────────────────── */

const taskFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().max(20_000).optional(),
  type: z.string().optional(),
  assignee: z.string().optional(),
  status: z.string().optional(),
  due: z.string().optional(),
};

const taskFieldSchema = {
  title: {
    type: "string",
    description: "Short task title (max 200 characters).",
  },
  description: {
    type: "string",
    description: "Details in Markdown (optional).",
  },
  type: { type: "string", description: "Task type name, e.g. Bug (optional)." },
  assignee: { type: "string", description: "Member name or email (optional)." },
  status: {
    type: "string",
    description: "Status name; defaults to the project's first status.",
  },
  due: {
    type: "string",
    description:
      "Due date as YYYY-MM-DD, or a word like 'tomorrow' (optional).",
  },
};

async function buildItems(
  call: ToolCall,
  statuses: { id: string; name: string }[],
  rows: z.infer<z.ZodObject<typeof taskFields>>[],
  defaultAssignee?: string,
) {
  const [members, types] = await Promise.all([
    listMembers(call.ctx),
    listTaskTypes(call.ctx),
  ]);
  const memberOf = (v: string) =>
    pick("member", v, members, (m) => [m.name, m.email]).userId;
  const defaultId = defaultAssignee ? memberOf(defaultAssignee) : null;
  return rows.map((row) => ({
    title: row.title,
    description: row.description ? markdownToDoc(row.description) : null,
    taskTypeId: row.type
      ? pick("task type", row.type, types, (t) => [t.name]).id
      : null,
    assigneeId: row.assignee ? memberOf(row.assignee) : defaultId,
    statusId: row.status
      ? pick("status", row.status, statuses, (s) => [s.name]).id
      : null,
    deadline: parseDue(row.due) ?? null,
  }));
}

const TOOLS: Tool[] = [
  {
    name: "list_projects",
    description: "List the projects in this workspace.",
    write: false,
    inputSchema: { type: "object", properties: {} },
    async run({ ctx }) {
      const projects = await listProjects(ctx);
      return JSON.stringify(
        projects.map((p) => ({
          name: p.name,
          description: p.description ?? null,
        })),
        null,
        2,
      );
    },
  },
  {
    name: "get_project_context",
    description:
      "Statuses, task types and members available for a project. Call this before creating tasks if unsure which names are valid.",
    write: false,
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Project name." } },
      required: ["project"],
    },
    async run({ ctx }, args) {
      const { project } = z.object({ project: z.string() }).parse(args);
      const { project: found, statuses } = await resolveProject(ctx, project);
      const [members, types] = await Promise.all([
        listMembers(ctx),
        listTaskTypes(ctx),
      ]);
      return JSON.stringify(
        {
          project: found.name,
          boards: (await listBoards(ctx, found.id)).map((b) => b.name),
          statuses: statuses.map((s) => s.name),
          taskTypes: types.map((t) => t.name),
          members: members.map((m) => ({ name: m.name, email: m.email })),
        },
        null,
        2,
      );
    },
  },
  {
    name: "create_task",
    description: "Create one task in a project.",
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project name." },
        board: boardFieldSchema,
        ...taskFieldSchema,
      },
      required: ["project", "title"],
    },
    async run(call, args) {
      const input = z
        .object({
          project: z.string(),
          board: z.string().optional(),
          ...taskFields,
        })
        .parse(args);
      const { project, statuses } = await resolveProject(
        call.ctx,
        input.project,
      );
      const [item] = await buildItems(call, statuses, [input]);
      const boardId = await resolveBoard(call.ctx, project.id, input.board);
      const created = await createTask(call.ctx, {
        projectId: project.id,
        boardId,
        statusId: item.statusId ?? statuses[0].id,
        title: item.title,
        description: item.description,
        taskTypeId: item.taskTypeId,
        assigneeId: item.assigneeId,
        deadline: item.deadline,
      });
      await audit(call, "task.create", created.id, { project: project.name });
      return `Created "${created.title}"\n${taskUrl(call.ctx, project.id, created.id)}`;
    },
  },
  {
    name: "create_tasks",
    description: `Create several tasks in one project at once (up to ${MAX_BATCH}). All are created or none are.`,
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project name." },
        board: boardFieldSchema,
        default_assignee: {
          type: "string",
          description: "Used for tasks without their own assignee (optional).",
        },
        tasks: {
          type: "array",
          maxItems: MAX_BATCH,
          items: {
            type: "object",
            properties: taskFieldSchema,
            required: ["title"],
          },
        },
      },
      required: ["project", "tasks"],
    },
    async run(call, args) {
      const input = z
        .object({
          project: z.string(),
          board: z.string().optional(),
          default_assignee: z.string().optional(),
          tasks: z.array(z.object(taskFields)).min(1).max(MAX_BATCH),
        })
        .parse(args);
      const { project, statuses } = await resolveProject(
        call.ctx,
        input.project,
      );
      const items = await buildItems(
        call,
        statuses,
        input.tasks,
        input.default_assignee,
      );
      const boardId = await resolveBoard(call.ctx, project.id, input.board);
      const created = await createTasks(call.ctx, {
        projectId: project.id,
        statusId: statuses[0].id,
        boardId,
        items,
      });
      await audit(call, "task.create_batch", null, {
        project: project.name,
        count: created.length,
      });
      return [
        `Created ${created.length} tasks in ${project.name}:`,
        ...created.map(
          (t) => `- ${t.title}: ${taskUrl(call.ctx, project.id, t.id)}`,
        ),
      ].join("\n");
    },
  },
  {
    name: "search_tasks",
    description:
      "Find tasks by words in the title. Returns ids you can use with add_comment and update_task.",
    write: false,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: {
          type: "number",
          description: "Max results (default 10, up to 25).",
        },
      },
      required: ["query"],
    },
    async run({ ctx }, args) {
      const { query, limit } = z
        .object({
          query: z.string().min(1),
          limit: z.number().int().min(1).max(25).optional(),
        })
        .parse(args);
      const found = await searchTasks(ctx, query, undefined, limit ?? 10);
      if (found.length === 0) return "No matching tasks.";
      return found
        .map((t) => `${t.id} | ${t.title} | ${t.projectName} | ${t.statusName}`)
        .join("\n");
    },
  },
  {
    name: "add_comment",
    description: "Add a comment (Markdown) to a task.",
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        task_id: {
          type: "string",
          description: "Task id from search_tasks or a task link.",
        },
        text: { type: "string" },
      },
      required: ["task_id", "text"],
    },
    async run(call, args) {
      const { task_id, text } = z
        .object({
          task_id: z.uuid(),
          text: z.string().trim().min(1).max(20_000),
        })
        .parse(args);
      await addComment(call.ctx, {
        taskId: task_id,
        body: markdownToDoc(text),
      });
      await audit(call, "task.comment", task_id);
      return "Comment added.";
    },
  },
  {
    name: "update_task",
    description:
      "Change a task's title, status, assignee or due date. Pass assignee or due as 'none' to clear.",
    write: true,
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string" },
        title: { type: "string" },
        status: { type: "string" },
        assignee: { type: "string" },
        due: { type: "string" },
      },
      required: ["task_id"],
    },
    async run(call, args) {
      const input = z
        .object({
          task_id: z.uuid(),
          title: z.string().trim().min(1).max(200).optional(),
          status: z.string().optional(),
          assignee: z.string().optional(),
          due: z.string().optional(),
        })
        .parse(args);
      const detail = await getTaskDetail(call.ctx, input.task_id);
      if (!detail) throw new UserError("Task not found.");

      let statusId: string | undefined;
      if (input.status) {
        const statuses = await listStatuses(call.ctx, detail.task.projectId);
        statusId = pick("status", input.status, statuses, (s) => [s.name]).id;
      }
      let assigneeId: string | null | undefined;
      if (input.assignee !== undefined) {
        if (/^(none|unassigned|null)$/i.test(input.assignee.trim()))
          assigneeId = null;
        else {
          const members = await listMembers(call.ctx);
          assigneeId = pick("member", input.assignee, members, (m) => [
            m.name,
            m.email,
          ]).userId;
        }
      }
      const updated = await updateTask(call.ctx, {
        taskId: input.task_id,
        title: input.title,
        statusId,
        assigneeId,
        deadline: parseDue(input.due),
      });
      await audit(call, "task.update", updated.id);
      return `Updated "${updated.title}"\n${taskUrl(call.ctx, updated.projectId, updated.id)}`;
    },
  },
];

export function listTools(scope: "read" | "write") {
  return TOOLS.filter((t) => scope === "write" || !t.write).map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { readOnlyHint: !t.write },
  }));
}

export type ToolResult = { text: string; isError: boolean };

export async function callTool(
  call: ToolCall,
  name: string,
  args: unknown,
): Promise<ToolResult | null> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return null;
  if (tool.write && call.scope !== "write") {
    return { text: "This token is read-only.", isError: true };
  }
  try {
    return { text: await tool.run(call, args ?? {}), isError: false };
  } catch (error) {
    if (error instanceof UserError)
      return { text: error.userMessage, isError: true };
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      return {
        text: `Invalid arguments: ${issue?.path.join(".") || "input"}: ${issue?.message}`,
        isError: true,
      };
    }
    console.error("[mcp] tool failed", name, error);
    return {
      text: "The tool failed. Check the arguments and try again.",
      isError: true,
    };
  }
}
