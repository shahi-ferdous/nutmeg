import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  extractAttachmentIds,
  toPlainDoc,
  type RichTextDoc,
} from "@/lib/richtext";
import { attachment } from "@/server/db/schema";
import { tenantScope, withTenant } from "@/server/db/tenant";
import {
  addComment,
  deleteComment,
  listComments,
  updateComment,
} from "@/server/services/comments";
import { listProjects, listStatuses } from "@/server/services/projects";
import { createTask, updateTask } from "@/server/services/tasks";
import { UserError } from "@/server/errors";
import { addMember, createUser, seedWorkspace } from "@/test/factories";

const text = (value: string): RichTextDoc => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: value }] }],
});

const withImage = (id: string, slug = "acme"): RichTextDoc => ({
  type: "doc",
  content: [{ type: "image", attrs: { src: `/api/files/${slug}/${id}` } }],
});

async function setup() {
  const owner = await createUser("Owner");
  const seeded = await seedWorkspace(owner, "Acme");
  const project = (await listProjects(seeded.ctx))[0];
  const statuses = await listStatuses(seeded.ctx, project.id);
  const created = await createTask(seeded.ctx, {
    projectId: project.id,
    statusId: statuses[0].id,
    title: "Login page crashes",
  });
  return { owner, ...seeded, project, statuses, task: created };
}

async function insertAttachment(
  ctx: Awaited<ReturnType<typeof setup>>["ctx"],
  taskId: string | null = null,
) {
  const id = crypto.randomUUID();
  await withTenant(tenantScope(ctx), (tx) =>
    tx.insert(attachment).values({
      id,
      workspaceId: ctx.workspace.id,
      taskId,
      uploadedBy: ctx.user.id,
      storageKey: `workspaces/${ctx.workspace.id}/files/${id}.png`,
      filename: "shot.png",
      contentType: "image/png",
      extension: "png",
      sizeBytes: 1000,
      status: "ready",
    }),
  );
  return id;
}

async function taskOfAttachment(
  ctx: Awaited<ReturnType<typeof setup>>["ctx"],
  id: string,
) {
  const [row] = await withTenant(tenantScope(ctx), (tx) =>
    tx.select().from(attachment).where(eq(attachment.id, id)),
  );
  return row?.taskId ?? null;
}

describe("comments", () => {
  it("lists comments oldest first with their author", async () => {
    const { ctx, task } = await setup();
    await addComment(ctx, { taskId: task.id, body: text("first") });
    await addComment(ctx, { taskId: task.id, body: text("second") });

    const comments = await listComments(ctx, task.id);
    expect(
      comments.map((c) => c.body.content?.[0]?.content?.[0]?.text),
    ).toEqual(["first", "second"]);
    expect(comments[0].author.name).toBe("Owner");
  });

  it("keeps comments inside their workspace", async () => {
    const { ctx, task } = await setup();
    await addComment(ctx, { taskId: task.id, body: text("private") });

    const stranger = await seedWorkspace(await createUser("Stranger"), "Other");
    expect(await listComments(stranger.ctx, task.id)).toEqual([]);
    await expect(
      addComment(stranger.ctx, { taskId: task.id, body: text("sneaky") }),
    ).rejects.toBeInstanceOf(UserError);
  });

  it("lets only the author edit, and marks the comment edited", async () => {
    const { ctx, workspace, task } = await setup();
    const comment = await addComment(ctx, {
      taskId: task.id,
      body: text("v1"),
    });
    expect(comment.editedAt).toBeNull();

    const edited = await updateComment(ctx, {
      commentId: comment.id,
      body: text("v2"),
    });
    expect(edited.editedAt).not.toBeNull();

    const colleague = await createUser("Colleague");
    const member = await addMember(workspace, colleague, "member");
    const colleagueCtx = {
      user: {
        id: colleague.id,
        name: colleague.name,
        email: colleague.email,
        image: null,
      },
      workspace,
      member,
    };
    await expect(
      updateComment(colleagueCtx, {
        commentId: comment.id,
        body: text("hijack"),
      }),
    ).rejects.toBeInstanceOf(UserError);
  });

  it("lets authors and workspace admins delete, but not other members", async () => {
    const { ctx, workspace, task } = await setup();
    const colleague = await createUser("Colleague");
    const member = await addMember(workspace, colleague, "member");
    const colleagueCtx = {
      user: {
        id: colleague.id,
        name: colleague.name,
        email: colleague.email,
        image: null,
      },
      workspace,
      member,
    };

    const ownersComment = await addComment(ctx, {
      taskId: task.id,
      body: text("mine"),
    });
    await expect(
      deleteComment(colleagueCtx, ownersComment.id),
    ).rejects.toBeInstanceOf(UserError);

    // The admin (owner) can moderate a member's comment.
    const membersComment = await addComment(colleagueCtx, {
      taskId: task.id,
      body: text("theirs"),
    });
    await deleteComment(ctx, membersComment.id);

    // The author can delete their own.
    await deleteComment(ctx, ownersComment.id);

    expect(await listComments(ctx, task.id)).toEqual([]);
  });

  it("attaches pasted screenshots to the task", async () => {
    const { ctx, task } = await setup();
    const fileId = await insertAttachment(ctx);
    expect(await taskOfAttachment(ctx, fileId)).toBeNull();

    await addComment(ctx, { taskId: task.id, body: withImage(fileId) });
    expect(await taskOfAttachment(ctx, fileId)).toBe(task.id);
  });
});

describe("embedded attachments", () => {
  it("links images in a new task's description", async () => {
    const { ctx, project, statuses } = await setup();
    const fileId = await insertAttachment(ctx);

    const created = await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "With screenshot",
      description: withImage(fileId),
    });
    expect(await taskOfAttachment(ctx, fileId)).toBe(created.id);
  });

  it("links images added when a description is edited", async () => {
    const { ctx, task } = await setup();
    const fileId = await insertAttachment(ctx);
    await updateTask(ctx, { taskId: task.id, description: withImage(fileId) });
    expect(await taskOfAttachment(ctx, fileId)).toBe(task.id);
  });

  it("never steals a file that already belongs to another task", async () => {
    const { ctx, project, statuses, task } = await setup();
    const fileId = await insertAttachment(ctx, task.id);

    await createTask(ctx, {
      projectId: project.id,
      statusId: statuses[0].id,
      title: "Copycat",
      description: withImage(fileId),
    });
    expect(await taskOfAttachment(ctx, fileId)).toBe(task.id);
  });

  it("ignores files from another workspace", async () => {
    const { ctx, task } = await setup();
    const stranger = await seedWorkspace(await createUser("Stranger"), "Other");
    const foreignFile = await insertAttachment(stranger.ctx);

    await updateTask(ctx, {
      taskId: task.id,
      description: withImage(foreignFile),
    });
    expect(await taskOfAttachment(stranger.ctx, foreignFile)).toBeNull();
  });
});

describe("extractAttachmentIds", () => {
  const id = "3f2b8a52-6c1d-4a3e-9d10-0a1b2c3d4e5f";

  it("finds uploaded images, de-duplicated, ignoring external URLs", () => {
    const doc: RichTextDoc = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: `/api/files/acme/${id}` } },
        { type: "image", attrs: { src: `/api/files/acme/${id}` } },
        { type: "image", attrs: { src: "https://example.com/a.png" } },
        {
          type: "bulletList",
          content: [
            { type: "image", attrs: { src: "/api/files/acme/not-a-uuid" } },
          ],
        },
      ],
    };
    expect(extractAttachmentIds(doc)).toEqual([id]);
    expect(extractAttachmentIds(null)).toEqual([]);
  });
});

describe("toPlainDoc", () => {
  it("turns ProseMirror's null-prototype attrs into plain objects", () => {
    // Tiptap's getJSON() hands out attrs created with Object.create(null).
    // React cannot send those to a Server Function, so images silently broke
    // saving until the editor started emitting plain JSON.
    const attrs = Object.create(null) as Record<string, unknown>;
    attrs.src = "/api/files/acme/3f2b8a52-6c1d-4a3e-9d10-0a1b2c3d4e5f";
    const doc: RichTextDoc = {
      type: "doc",
      content: [{ type: "image", attrs }],
    };

    expect(Object.getPrototypeOf(doc.content![0].attrs)).toBeNull();
    const plain = toPlainDoc(doc);
    expect(Object.getPrototypeOf(plain.content![0].attrs)).toBe(
      Object.prototype,
    );
    expect(plain).toEqual(doc);
  });
});
