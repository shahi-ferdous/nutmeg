import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { RichTextDoc } from "@/lib/richtext";
import { extractAttachmentIds } from "@/lib/richtext";
import type { Transaction } from "@/server/db";
import { attachment } from "@/server/db/schema";

/**
 * Attach the files a document embeds to a task.
 *
 * Images are uploaded before the task (or comment) that shows them exists, so
 * they start with no task. Once the document is saved, claim every embedded
 * file that is still unattached. Files already belonging to another task are
 * left alone: copying someone else's image path into a description must not
 * move that file.
 *
 * Runs inside the caller's tenant transaction, so RLS and the explicit
 * workspace filter both apply.
 */
export async function linkEmbeddedAttachments(
  tx: Transaction,
  input: {
    workspaceId: string;
    taskId: string;
    projectId: string;
    doc: RichTextDoc | null | undefined;
  },
): Promise<number> {
  const ids = extractAttachmentIds(input.doc);
  if (ids.length === 0) return 0;

  const updated = await tx
    .update(attachment)
    .set({
      taskId: input.taskId,
      projectId: input.projectId,
      updatedAt: new Date(),
    })
    .where(
      and(
        inArray(attachment.id, ids),
        eq(attachment.workspaceId, input.workspaceId),
        isNull(attachment.taskId),
        isNull(attachment.deletedAt),
      ),
    )
    .returning({ id: attachment.id });

  return updated.length;
}
