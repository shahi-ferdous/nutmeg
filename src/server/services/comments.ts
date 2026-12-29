import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { RichTextDoc } from "@/lib/richtext";
import type { MembershipContext } from "@/server/auth-guard";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { task, taskComment, user } from "@/server/db/schema";
import { UserError } from "@/server/errors";
import { linkEmbeddedAttachments } from "./attachment-links";

export type CommentView = {
  id: string;
  taskId: string;
  body: RichTextDoc;
  createdAt: Date;
  editedAt: Date | null;
  author: { id: string; name: string; image: string | null };
};

const commentSelection = {
  id: taskComment.id,
  taskId: taskComment.taskId,
  body: taskComment.body,
  createdAt: taskComment.createdAt,
  editedAt: taskComment.editedAt,
  authorId: user.id,
  authorName: user.name,
  authorImage: user.image,
};

type CommentRow = {
  id: string;
  taskId: string;
  body: RichTextDoc;
  createdAt: Date;
  editedAt: Date | null;
  authorId: string;
  authorName: string;
  authorImage: string | null;
};

function toView(row: CommentRow): CommentView {
  return {
    id: row.id,
    taskId: row.taskId,
    body: row.body,
    createdAt: row.createdAt,
    editedAt: row.editedAt,
    author: { id: row.authorId, name: row.authorName, image: row.authorImage },
  };
}

/** Comments on a task, oldest first (a conversation reads top to bottom). */
export async function listComments(
  ctx: MembershipContext,
  taskId: string,
): Promise<CommentView[]> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const rows = await tx
      .select(commentSelection)
      .from(taskComment)
      .innerJoin(user, eq(user.id, taskComment.authorId))
      .where(
        and(
          eq(taskComment.workspaceId, ctx.workspace.id),
          eq(taskComment.taskId, taskId),
          isNull(taskComment.deletedAt),
        ),
      )
      .orderBy(asc(taskComment.createdAt));
    return rows.map(toView);
  });
}

export async function addComment(
  ctx: MembershipContext,
  input: { taskId: string; body: RichTextDoc },
): Promise<CommentView> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [found] = await tx
      .select({ id: task.id, projectId: task.projectId })
      .from(task)
      .where(
        and(
          eq(task.id, input.taskId),
          eq(task.workspaceId, ctx.workspace.id),
          isNull(task.deletedAt),
        ),
      )
      .limit(1);
    if (!found) throw new UserError("That task no longer exists.");

    const [created] = await tx
      .insert(taskComment)
      .values({
        workspaceId: ctx.workspace.id,
        taskId: found.id,
        authorId: ctx.user.id,
        body: input.body,
      })
      .returning({ id: taskComment.id });

    // Screenshots were uploaded before the comment existed: attach them to the
    // task so they count as referenced and show up in storage views.
    await linkEmbeddedAttachments(tx, {
      workspaceId: ctx.workspace.id,
      taskId: found.id,
      projectId: found.projectId,
      doc: input.body,
    });

    const [row] = await tx
      .select(commentSelection)
      .from(taskComment)
      .innerJoin(user, eq(user.id, taskComment.authorId))
      .where(eq(taskComment.id, created.id))
      .limit(1);
    return toView(row);
  });
}

/** Only the author can edit their comment. */
export async function updateComment(
  ctx: MembershipContext,
  input: { commentId: string; body: RichTextDoc },
): Promise<CommentView> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [existing] = await tx
      .select({
        id: taskComment.id,
        authorId: taskComment.authorId,
        taskId: taskComment.taskId,
      })
      .from(taskComment)
      .where(
        and(
          eq(taskComment.id, input.commentId),
          eq(taskComment.workspaceId, ctx.workspace.id),
          isNull(taskComment.deletedAt),
        ),
      )
      .limit(1);
    if (!existing) throw new UserError("That comment no longer exists.");
    if (existing.authorId !== ctx.user.id) {
      throw new UserError("You can only edit your own comments.");
    }

    const now = new Date();
    await tx
      .update(taskComment)
      .set({ body: input.body, editedAt: now, updatedAt: now })
      .where(eq(taskComment.id, existing.id));

    const [parent] = await tx
      .select({ projectId: task.projectId })
      .from(task)
      .where(eq(task.id, existing.taskId))
      .limit(1);
    if (parent) {
      await linkEmbeddedAttachments(tx, {
        workspaceId: ctx.workspace.id,
        taskId: existing.taskId,
        projectId: parent.projectId,
        doc: input.body,
      });
    }

    const [row] = await tx
      .select(commentSelection)
      .from(taskComment)
      .innerJoin(user, eq(user.id, taskComment.authorId))
      .where(eq(taskComment.id, existing.id))
      .limit(1);
    return toView(row);
  });
}

/** The author, or a workspace admin (moderation), can delete a comment. */
export async function deleteComment(
  ctx: MembershipContext,
  commentId: string,
): Promise<void> {
  await withTenant(tenantScope(ctx), async (tx) => {
    const [existing] = await tx
      .select({ id: taskComment.id, authorId: taskComment.authorId })
      .from(taskComment)
      .where(
        and(
          eq(taskComment.id, commentId),
          eq(taskComment.workspaceId, ctx.workspace.id),
          isNull(taskComment.deletedAt),
        ),
      )
      .limit(1);
    if (!existing) return;

    const isAuthor = existing.authorId === ctx.user.id;
    if (!isAuthor && ctx.member.role !== "admin") {
      throw new UserError("You can only delete your own comments.");
    }

    await tx
      .update(taskComment)
      .set({ deletedAt: new Date() })
      .where(eq(taskComment.id, existing.id));
  });
}
