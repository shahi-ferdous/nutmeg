import { z } from "zod";
import { isEmptyDoc, isRichTextDoc, type RichTextDoc } from "@/lib/richtext";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const hexColorSchema = z
  .string()
  .regex(HEX_COLOR, "Must be a hex colour like #4f46e5");

export const workspaceRoleSchema = z.enum(["admin", "member"]);
export const statusCategorySchema = z.enum(["todo", "in_progress", "done"]);
export const taskLinkTypeSchema = z.enum(["related", "blocks", "duplicates"]);

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name is too short")
    .max(60, "Name is too long"),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  description: z.string().trim().max(500).optional().nullable(),
});

export const updateProjectSchema = createProjectSchema.extend({
  projectId: z.uuid(),
});

export const createStatusSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(40),
  color: hexColorSchema.default("#64748b"),
  category: statusCategorySchema.default("todo"),
});

export const updateStatusSchema = createStatusSchema.extend({
  statusId: z.uuid(),
});

export const reorderStatusesSchema = z.object({
  projectId: z.uuid(),
  statusIds: z.array(z.uuid()).min(1),
});

export const createTaskTypeSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(40),
  color: hexColorSchema.default("#64748b"),
});

export const updateTaskTypeSchema = createTaskTypeSchema.extend({
  taskTypeId: z.uuid(),
});

export const createTaskSchema = z.object({
  projectId: z.uuid(),
  statusId: z.uuid(),
  boardId: z.uuid().optional().nullable(),
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.unknown().optional(),
  taskTypeId: z.uuid().optional().nullable(),
  assigneeId: z.string().optional().nullable(),
  deadline: z.coerce.date().optional().nullable(),
});

export const createTasksBatchSchema = z.object({
  projectId: z.uuid(),
  statusId: z.uuid(),
  boardId: z.uuid().optional().nullable(),
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1, "Every task needs a title").max(200),
        description: z.unknown().optional(),
        taskTypeId: z.uuid().optional().nullable(),
        assigneeId: z.string().optional().nullable(),
        deadline: z.coerce.date().optional().nullable(),
        statusId: z.uuid().optional().nullable(),
      }),
    )
    .min(1)
    .max(200),
});

export const updateTaskSchema = z.object({
  taskId: z.uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.unknown().optional(),
  taskTypeId: z.uuid().optional().nullable(),
  statusId: z.uuid().optional(),
  boardId: z.uuid().optional(),
  assigneeId: z.string().optional().nullable(),
  deadline: z.coerce.date().optional().nullable(),
});

export const boardNameSchema = z
  .string()
  .trim()
  .min(1, "Give the board a name.")
  .max(60, "Keep board names under 60 characters.");

export const moveTaskSchema = z.object({
  taskId: z.uuid(),
  statusId: z.uuid(),
  beforeTaskId: z.uuid().optional().nullable(),
  afterTaskId: z.uuid().optional().nullable(),
});

export const deleteTaskSchema = z.object({ taskId: z.uuid() });

export const createTaskLinkSchema = z.object({
  sourceTaskId: z.uuid(),
  targetTaskId: z.uuid(),
  linkType: taskLinkTypeSchema.default("related"),
});

export const deleteTaskLinkSchema = z.object({ linkId: z.uuid() });

export const createInviteSchema = z.object({
  role: workspaceRoleSchema.default("member"),
  expiresInDays: z.coerce.number().int().min(1).max(365).default(7),
  maxUses: z.coerce.number().int().min(1).max(1000).default(1),
});

export const addMemberAccountSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address.")
    .max(254),
  role: workspaceRoleSchema.default("member"),
});

export const inviteTokenSchema = z.string().min(16).max(200);

export const updateMemberRoleSchema = z.object({
  userId: z.string().min(1),
  role: workspaceRoleSchema,
});

export const removeMemberSchema = z.object({ userId: z.string().min(1) });

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(60),
});

export const presignUploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  // What the browser reported. Images must match it; documents are typed by
  // extension on the server (browsers often send nothing for them), so an
  // empty value is fine. The storage service has the final say.
  contentType: z.string().trim().max(255),
  size: z.coerce.number().int().positive(),
});

export const confirmUploadSchema = z.object({
  attachmentId: z.uuid(),
  taskId: z.uuid().optional().nullable(),
  /** Client-measured dimensions; display metadata only, never trusted for auth. */
  width: z.coerce.number().int().positive().max(20000).optional().nullable(),
  height: z.coerce.number().int().positive().max(20000).optional().nullable(),
});

export const deleteAttachmentSchema = z.object({ attachmentId: z.uuid() });

export const bulkDeleteAttachmentsSchema = z.object({
  attachmentIds: z.array(z.uuid()).min(1).max(500),
});

/* ── comments ─────────────────────────────────────────────────────────────── */

/** Comments are rich text; cap the stored JSON so one cannot bloat the table. */
const MAX_COMMENT_JSON_CHARS = 100_000;

export const commentBodySchema = z
  .unknown()
  .refine(
    (value) => isRichTextDoc(value) && !isEmptyDoc(value),
    "Write something or paste a screenshot first.",
  )
  .refine(
    (value) => JSON.stringify(value).length <= MAX_COMMENT_JSON_CHARS,
    "That comment is too long.",
  )
  .transform((value) => value as RichTextDoc);

export const addCommentSchema = z.object({
  taskId: z.uuid(),
  body: commentBodySchema,
});

export const updateCommentSchema = z.object({
  commentId: z.uuid(),
  body: commentBodySchema,
});

export const deleteCommentSchema = z.object({ commentId: z.uuid() });
