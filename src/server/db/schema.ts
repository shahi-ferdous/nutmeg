import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { RichTextDoc } from "@/lib/richtext";
import { DEFAULT_WORKSPACE_STORAGE_BYTES } from "../storage/limits";

/* ────────────────────────────────────────────────────────────────────────────
 * Better Auth — identity tables (managed by Better Auth, no tenant scoping).
 * ──────────────────────────────────────────────────────────────────────────── */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  /**
   * Index into the avatar palette (src/lib/avatar-colors.ts). Picked at sign-up
   * as the least-used colour, so people get distinct colours until the palette
   * runs out. Null for rows created outside Better Auth: a hash of the id is
   * used then.
   */
  avatarColor: smallint("avatar_color"),
  /** Added by Better Auth's two-factor plugin. */
  twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/* ────────────────────────────────────────────────────────────────────────────
 * Enums
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * TOTP secrets for platform admins, managed by Better Auth's two-factor plugin.
 * Column names must match what the plugin expects.
 */
export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true).notNull(),
    failedVerificationCount: integer("failed_verification_count")
      .default(0)
      .notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("two_factor_secret_idx").on(t.secret),
    index("two_factor_user_id_idx").on(t.userId),
  ],
);

export const workspaceRole = pgEnum("workspace_role", ["admin", "member"]);

/**
 * A suspended workspace is fully locked out: its members cannot read, write or
 * upload, and nobody can join it. Data is retained and restored on resume.
 */
export const workspaceStatus = pgEnum("workspace_status", [
  "active",
  "suspended",
]);
export const statusCategory = pgEnum("status_category", [
  "todo",
  "in_progress",
  "done",
]);
export const taskLinkType = pgEnum("task_link_type", [
  "related",
  "blocks",
  "duplicates",
]);

/**
 * Lifecycle of an attachment.
 *
 * `pending`  — presigned URL issued, quota reserved, upload not yet verified.
 * `ready`    — object verified in R2 and counted against the quota.
 * `failed`   — verification failed, or the reservation expired unused.
 * `orphaned` — the object may still exist in R2 but the row was superseded,
 *              so reconciliation should look at it.
 */
export const attachmentStatus = pgEnum("attachment_status", [
  "pending",
  "ready",
  "orphaned",
  "failed",
]);

/* ────────────────────────────────────────────────────────────────────────────
 * Tenancy — workspace is the tenant root. Every tenant table carries
 * workspace_id and is guarded by app-layer scoping + RLS (see drizzle/).
 * ──────────────────────────────────────────────────────────────────────────── */

export const workspace = pgTable(
  "workspace",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    storageUsedBytes: bigint("storage_used_bytes", { mode: "number" })
      .default(0)
      .notNull(),
    /**
     * Bytes held by in-flight uploads. Reserved atomically before a presigned
     * URL is issued, then moved into `storage_used_bytes` on confirmation.
     * Sequential uploads cannot overshoot the limit because the guard lives in
     * the UPDATE's WHERE clause.
     */
    storageReservedBytes: bigint("storage_reserved_bytes", { mode: "number" })
      .default(0)
      .notNull(),
    storageLimitBytes: bigint("storage_limit_bytes", { mode: "number" })
      .default(DEFAULT_WORKSPACE_STORAGE_BYTES) // runtime inserts pass it explicitly
      .notNull(),
    status: workspaceStatus("status").default("active").notNull(),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspendedBy: text("suspended_by").references(() => user.id, {
      onDelete: "set null",
    }),
    suspendedReason: text("suspended_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("workspace_slug_key").on(t.slug),
    index("workspace_owner_id_idx").on(t.ownerId),
    index("workspace_status_idx").on(t.status),
  ],
);

export const workspaceMember = pgTable(
  "workspace_member",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: workspaceRole("role").default("member").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("workspace_member_workspace_user_key").on(
      t.workspaceId,
      t.userId,
    ),
    index("workspace_member_user_id_idx").on(t.userId),
  ],
);

export const invitation = pgTable(
  "invitation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    role: workspaceRole("role").default("member").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    maxUses: integer("max_uses").default(1).notNull(),
    uses: integer("uses").default(0).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("invitation_token_hash_key").on(t.tokenHash),
    index("invitation_workspace_id_idx").on(t.workspaceId),
  ],
);

/* ────────────────────────────────────────────────────────────────────────────
 * Projects, statuses, task types
 * ──────────────────────────────────────────────────────────────────────────── */

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    sortOrder: integer("sort_order").default(0).notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("project_workspace_id_idx").on(t.workspaceId, t.sortOrder)],
);

export const status = pgTable(
  "status",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").default("#64748b").notNull(),
    category: statusCategory("category").default("todo").notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("status_project_id_idx").on(t.projectId, t.sortOrder),
    index("status_workspace_id_idx").on(t.workspaceId),
  ],
);

/**
 * A board groups a project's tasks, for example one per module of an app.
 * Boards share the project's statuses as their columns, and every task sits on
 * exactly one board. A project always has at least one.
 */
export const board = pgTable(
  "board",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("board_project_id_idx").on(t.projectId, t.sortOrder),
    index("board_workspace_id_idx").on(t.workspaceId),
  ],
);

export type Board = typeof board.$inferSelect;

export const taskType = pgTable(
  "task_type",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").default("#64748b").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("task_type_workspace_id_idx").on(t.workspaceId)],
);

/* ────────────────────────────────────────────────────────────────────────────
 * Tasks
 * ──────────────────────────────────────────────────────────────────────────── */

export const task = pgTable(
  "task",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: jsonb("description").$type<RichTextDoc | null>(),
    taskTypeId: uuid("task_type_id").references(() => taskType.id, {
      onDelete: "set null",
    }),
    statusId: uuid("status_id")
      .notNull()
      .references(() => status.id, { onDelete: "restrict" }),
    boardId: uuid("board_id")
      .notNull()
      .references(() => board.id, { onDelete: "restrict" }),
    assigneeId: text("assignee_id").references(() => user.id, {
      onDelete: "set null",
    }),
    deadline: timestamp("deadline", { withTimezone: true }),
    rank: doublePrecision("rank").notNull(),
    /**
     * Set by a database trigger when the task enters a "done" status and
     * cleared when it leaves. `completedBy` is the assignee at that moment.
     */
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: text("completed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("task_workspace_id_idx").on(t.workspaceId),
    index("task_board_idx").on(t.projectId, t.statusId, t.rank),
    index("task_board_id_idx").on(t.boardId),
    index("task_assignee_idx").on(t.assigneeId),
    index("task_deadline_idx").on(t.deadline),
    index("task_completed_idx").on(t.workspaceId, t.completedAt),
  ],
);

export const taskLink = pgTable(
  "task_link",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    sourceTaskId: uuid("source_task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    targetTaskId: uuid("target_task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    linkType: taskLinkType("link_type").default("related").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("task_link_unique_key").on(
      t.sourceTaskId,
      t.targetTaskId,
      t.linkType,
    ),
    index("task_link_target_idx").on(t.targetTaskId),
    index("task_link_workspace_id_idx").on(t.workspaceId),
  ],
);

/* ────────────────────────────────────────────────────────────────────────────
 * Comments
 * ──────────────────────────────────────────────────────────────────────────── */

export const taskComment = pgTable(
  "task_comment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    /** Rich text (Tiptap JSON), including pasted screenshots. */
    body: jsonb("body").$type<RichTextDoc>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    /** Set when the author changes the body after posting. */
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("task_comment_task_idx").on(t.taskId, t.createdAt),
    index("task_comment_workspace_id_idx").on(t.workspaceId),
  ],
);

/* ────────────────────────────────────────────────────────────────────────────
 * API tokens (MCP and other integrations)
 * ──────────────────────────────────────────────────────────────────────────── */

export const apiToken = pgTable(
  "api_token",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** The token acts as this user, inside this one workspace. */
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** SHA-256 of the token. The token itself is shown once and never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    /** First characters, so a token can be recognised in the list. */
    tokenPrefix: text("token_prefix").notNull(),
    scope: text("scope").$type<"read" | "write">().notNull().default("write"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("api_token_workspace_idx").on(t.workspaceId)],
);

/* ────────────────────────────────────────────────────────────────────────────
 * Attachments & audit
 * ──────────────────────────────────────────────────────────────────────────── */

export const attachment = pgTable(
  "attachment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** Logical organisation only — changing this never moves the object. */
    projectId: uuid("project_id").references(() => project.id, {
      onDelete: "set null",
    }),
    taskId: uuid("task_id").references(() => task.id, {
      onDelete: "set null",
    }),
    uploadedBy: text("uploaded_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    /** R2 object key: `workspaces/{workspaceId}/files/{uuid}.{ext}`. */
    storageKey: text("storage_key").notNull(),
    /** The user's original filename. Metadata only — never part of the key. */
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    extension: text("extension").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    /** ETag reported by R2, captured on confirmation. */
    etag: text("etag"),
    width: integer("width"),
    height: integer("height"),
    status: attachmentStatus("status").default("pending").notNull(),
    /** When a `pending` reservation stops being honoured. */
    reservationExpiresAt: timestamp("reservation_expires_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("attachment_workspace_storage_key_key").on(
      t.workspaceId,
      t.storageKey,
    ),
    index("attachment_workspace_created_idx").on(t.workspaceId, t.createdAt),
    index("attachment_workspace_status_idx").on(t.workspaceId, t.status),
    index("attachment_task_id_idx").on(t.taskId),
    index("attachment_project_id_idx").on(t.projectId),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => user.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("audit_log_workspace_created_idx").on(t.workspaceId, t.createdAt),
  ],
);

/* ────────────────────────────────────────────────────────────────────────────
 * Platform administration (cross-tenant, NOT tenant data)
 *
 * Rows here are reachable only through `withPlatformAdmin()`, and the table can
 * only be written from the CLI — no HTTP surface can create a platform admin.
 * ──────────────────────────────────────────────────────────────────────────── */

export const platformAdmin = pgTable("platform_admin", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  grantedBy: text("granted_by").references(() => user.id, {
    onDelete: "set null",
  }),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Instance-wide settings managed from the operator panel (not tenant data).
 *
 * Currently holds the object-storage connection under the key `storage`. The
 * app reads it to sign upload/download URLs; only a verified platform admin can
 * write it (see migration 0014). Secrets inside `value` are encrypted.
 */
export const platformSetting = pgTable("platform_setting", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Append-only record of every platform-admin action.
 *
 * Migration 0009 revokes UPDATE and DELETE on this table from the application
 * role, so admin history cannot be rewritten even with application-level access.
 */
export const platformAuditLog = pgTable(
  "platform_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("platform_audit_log_created_idx").on(t.createdAt),
    index("platform_audit_log_target_idx").on(t.targetType, t.targetId),
  ],
);

/* ────────────────────────────────────────────────────────────────────────────
 * Inferred types
 * ──────────────────────────────────────────────────────────────────────────── */

export type User = typeof user.$inferSelect;
export type Workspace = typeof workspace.$inferSelect;
export type WorkspaceStatus = Workspace["status"];
export type PlatformAdmin = typeof platformAdmin.$inferSelect;
export type PlatformSetting = typeof platformSetting.$inferSelect;
export type PlatformAuditLogEntry = typeof platformAuditLog.$inferSelect;
export type WorkspaceMember = typeof workspaceMember.$inferSelect;
export type WorkspaceRole = WorkspaceMember["role"];
export type Invitation = typeof invitation.$inferSelect;
export type Project = typeof project.$inferSelect;
export type Status = typeof status.$inferSelect;
export type StatusCategory = Status["category"];
export type TaskType = typeof taskType.$inferSelect;
export type Task = typeof task.$inferSelect;
export type TaskLink = typeof taskLink.$inferSelect;
export type TaskLinkType = TaskLink["linkType"];
export type ApiToken = typeof apiToken.$inferSelect;
export type TaskComment = typeof taskComment.$inferSelect;
export type Attachment = typeof attachment.$inferSelect;
export type AuditLogEntry = typeof auditLog.$inferSelect;
