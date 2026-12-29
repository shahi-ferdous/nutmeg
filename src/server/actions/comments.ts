"use server";

import { fail, ok, runAction, type ActionResult } from "@/lib/result";
import {
  addCommentSchema,
  deleteCommentSchema,
  updateCommentSchema,
} from "@/lib/validators";
import { requireMembership } from "@/server/auth-guard";
import { rateLimit } from "@/server/rate-limit";
import {
  addComment,
  deleteComment,
  listComments,
  updateComment,
  type CommentView,
} from "@/server/services/comments";

const TOO_FAST = "You're posting too quickly. Wait a moment and try again.";

export async function listCommentsAction(input: {
  slug: string;
  taskId: string;
}): Promise<ActionResult<CommentView[]>> {
  return runAction(async () => {
    const taskId = addCommentSchema.shape.taskId.parse(input.taskId);
    const ctx = await requireMembership(input.slug);
    return ok(await listComments(ctx, taskId));
  });
}

export async function addCommentAction(input: {
  slug: string;
  taskId: string;
  body: unknown;
}): Promise<ActionResult<CommentView>> {
  return runAction(async () => {
    const parsed = addCommentSchema.parse({
      taskId: input.taskId,
      body: input.body,
    });
    const ctx = await requireMembership(input.slug);
    if (!rateLimit(`comment:${ctx.user.id}`, 30, 60_000)) return fail(TOO_FAST);
    return ok(await addComment(ctx, parsed));
  });
}

export async function updateCommentAction(input: {
  slug: string;
  commentId: string;
  body: unknown;
}): Promise<ActionResult<CommentView>> {
  return runAction(async () => {
    const parsed = updateCommentSchema.parse({
      commentId: input.commentId,
      body: input.body,
    });
    const ctx = await requireMembership(input.slug);
    if (!rateLimit(`comment:${ctx.user.id}`, 30, 60_000)) return fail(TOO_FAST);
    return ok(await updateComment(ctx, parsed));
  });
}

export async function deleteCommentAction(input: {
  slug: string;
  commentId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = deleteCommentSchema.parse({ commentId: input.commentId });
    const ctx = await requireMembership(input.slug);
    await deleteComment(ctx, parsed.commentId);
    return ok();
  });
}
