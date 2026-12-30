import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipContext } from "@/server/auth-guard";
import { env } from "@/server/env";
import { listProjects, listStatuses } from "@/server/services/projects";
import {
  confirmUpload,
  createDownloadUrl,
  createUploadTicket,
} from "@/server/services/storage";
import { createTask, getTaskDetail } from "@/server/services/tasks";
import { contentDisposition } from "@/server/storage/limits";
import { htmlBytes, pngBytes } from "@/test/images";
import { createUser, seedWorkspace } from "@/test/factories";
import { putDirect, resetS3Mock } from "@/test/s3-mock";

vi.mock(
  "@aws-sdk/client-s3",
  async () => (await import("@/test/s3-mock")).s3Module,
);
vi.mock(
  "@aws-sdk/s3-request-presigner",
  async () => (await import("@/test/s3-mock")).presignerModule,
);

const enc = new TextEncoder();
function withHeader(header: number[] | string, size = 256): Uint8Array {
  const head = typeof header === "string" ? [...enc.encode(header)] : header;
  const out = new Uint8Array(Math.max(size, head.length)).fill(0x20);
  out.set(head);
  return out;
}

const PDF = () => withHeader("%PDF-1.7\n");
const ZIP = () => withHeader([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const OLE = () => withHeader([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const CSV = () => enc.encode("title,assignee\nFix login,Maya\n");

let counter = 0;
async function setup() {
  const owner = await createUser("Owner");
  return seedWorkspace(owner, `Docs ${++counter}`);
}

async function upload(
  ctx: MembershipContext,
  filename: string,
  bytes: Uint8Array,
  browserType = "",
  taskId: string | null = null,
) {
  const ticket = await createUploadTicket(ctx, {
    filename,
    contentType: browserType,
    size: bytes.byteLength,
  });
  putDirect(ticket.key, bytes, ticket.contentType);
  await confirmUpload(ctx, { attachmentId: ticket.attachmentId, taskId });
  return ticket;
}

beforeEach(() => resetS3Mock());

describe("document attachments", () => {
  it.each([
    ["spec.pdf", PDF(), "application/pdf"],
    [
      "notes.docx",
      ZIP(),
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    [
      "budget.xlsx",
      ZIP(),
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
    ["old.xls", OLE(), "application/vnd.ms-excel"],
    ["legacy.doc", OLE(), "application/msword"],
    ["import.csv", CSV(), "text/csv"],
    ["bundle.zip", ZIP(), "application/zip"],
  ])("accepts %s and stores it as %s", async (filename, bytes, mime) => {
    const ctx = (await setup()).ctx;
    // Browsers send odd or empty types for documents; the server decides.
    const ticket = await upload(
      ctx,
      filename,
      bytes,
      "application/octet-stream",
    );
    expect(ticket.contentType).toBe(mime);
  });

  it("types documents by extension, whatever the browser claims", async () => {
    const { ctx } = await setup();
    const ticket = await createUploadTicket(ctx, {
      filename: "report.csv",
      // What Windows browsers report for CSV when Excel is installed.
      contentType: "application/vnd.ms-excel",
      size: 64,
    });
    expect(ticket.contentType).toBe("text/csv");
  });

  it("rejects HTML, SVG, scripts and unknown types", async () => {
    const { ctx } = await setup();
    for (const filename of [
      "page.html",
      "logo.svg",
      "run.exe",
      "x.js",
      "noext",
    ]) {
      await expect(
        createUploadTicket(ctx, { filename, contentType: "", size: 64 }),
      ).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
    }
  });

  it("rejects a renamed file whose bytes don't match its extension", async () => {
    const { ctx } = await setup();
    await expect(upload(ctx, "fake.pdf", htmlBytes())).rejects.toMatchObject({
      code: "INVALID_UPLOAD",
    });
    await expect(upload(ctx, "fake.docx", PDF())).rejects.toMatchObject({
      code: "INVALID_UPLOAD",
    });
    // Binary content posing as text.
    await expect(upload(ctx, "fake.csv", pngBytes())).rejects.toMatchObject({
      code: "INVALID_UPLOAD",
    });
  });

  it("allows larger documents than images, up to MAX_FILE_BYTES", async () => {
    const { ctx } = await setup();
    expect(env.MAX_FILE_BYTES).toBeGreaterThan(env.MAX_UPLOAD_BYTES);
    const ticket = await createUploadTicket(ctx, {
      filename: "big.pdf",
      contentType: "application/pdf",
      size: env.MAX_UPLOAD_BYTES + 1,
    });
    expect(ticket.attachmentId).toBeTruthy();
    await expect(
      createUploadTicket(ctx, {
        filename: "huge.pdf",
        contentType: "application/pdf",
        size: env.MAX_FILE_BYTES + 1,
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });

  it("serves documents as downloads and images inline", async () => {
    const { ctx } = await setup();
    const doc = await upload(ctx, "Quarterly plan.pdf", PDF());
    const image = await upload(ctx, "shot.png", pngBytes(), "image/png");

    const docUrl = new URL(
      (await createDownloadUrl(ctx, doc.attachmentId))!.url,
    );
    const imageUrl = new URL(
      (await createDownloadUrl(ctx, image.attachmentId))!.url,
    );
    expect(docUrl.searchParams.get("response-content-disposition")).toMatch(
      /^attachment; filename="Quarterly plan.pdf"/,
    );
    expect(imageUrl.searchParams.get("response-content-disposition")).toMatch(
      /^inline;/,
    );
  });

  it("shows attached documents on the task", async () => {
    const { ctx } = await setup();
    const [project] = await listProjects(ctx);
    const [todo] = await listStatuses(ctx, project.id);
    const made = await createTask(ctx, {
      projectId: project.id,
      statusId: todo.id,
      title: "Needs the spec",
    });
    await upload(ctx, "spec.pdf", PDF(), "application/pdf", made.id);

    const detail = await getTaskDetail(ctx, made.id);
    expect(detail?.attachments).toHaveLength(1);
    expect(detail?.attachments[0]).toMatchObject({
      filename: "spec.pdf",
      contentType: "application/pdf",
      uploadedBy: ctx.user.id,
    });
  });
});

describe("contentDisposition", () => {
  it("keeps non-ASCII names and can't be split", () => {
    const value = contentDisposition("attachment", 'Résumé "final"\r\n.pdf');
    expect(value).not.toMatch(/[\r\n]/);
    expect(value).toContain('filename="R_sum_ final.pdf"');
    expect(value).toContain("filename*=UTF-8''R%C3%A9sum%C3%A9%20final.pdf");
  });
});
