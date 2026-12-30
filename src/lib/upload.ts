"use client";

import { toast } from "sonner";
import {
  confirmUploadAction,
  createUploadTicketAction,
} from "@/server/actions/storage";
import {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_IMAGE_BYTES,
  DOCUMENT_TYPES_LABEL,
  EXTENSION_TO_MIME,
  isAllowedDocumentExtension,
  isAllowedImageMime,
} from "@/server/storage/limits";

/**
 * Measure an image locally. These dimensions are display metadata only — they
 * are never trusted for anything security-relevant.
 */
async function measureDimensions(
  file: File,
): Promise<{ width: number | null; height: number | null }> {
  try {
    const bitmap = await createImageBitmap(file);
    const dimensions = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dimensions;
  } catch {
    return { width: null, height: null };
  }
}

export type UploadedFile = {
  attachmentId: string;
  /** Stable same-origin path; the server re-signs it on every request. */
  url: string;
  isImage: boolean;
};

function extensionOf(name: string): string | null {
  const index = name.lastIndexOf(".");
  if (index <= 0 || index === name.length - 1) return null;
  return name.slice(index + 1).toLowerCase();
}

const MB = 1024 * 1024;

/**
 * Upload any supported file (image or document): validate locally, PUT it
 * straight to storage with a presigned URL, then confirm so the workspace
 * quota is updated exactly once.
 */
export async function uploadFile(
  slug: string,
  file: File,
  taskId?: string | null,
): Promise<UploadedFile | null> {
  // Local pre-checks so obvious mistakes never reach the network. The server
  // repeats and owns these checks.
  const extension = extensionOf(file.name);
  const isImage =
    isAllowedImageMime(file.type) ||
    (extension !== null && extension in EXTENSION_TO_MIME);
  if (!isImage && !(extension && isAllowedDocumentExtension(extension))) {
    toast.error(
      `${file.name || "That file"} can't be attached. Use an image, or a ${DOCUMENT_TYPES_LABEL} file.`,
    );
    return null;
  }
  if (file.size <= 0) {
    toast.error(`${file.name || "That file"} is empty.`);
    return null;
  }
  const limit = isImage ? DEFAULT_MAX_IMAGE_BYTES : DEFAULT_MAX_FILE_BYTES;
  if (file.size > limit) {
    toast.error(
      `${isImage ? "Images" : "Files"} must be under ${Math.round(limit / MB)} MB.`,
    );
    return null;
  }

  const ticket = await createUploadTicketAction({
    slug,
    filename: file.name || "image",
    contentType: file.type,
    size: file.size,
  });

  if (!ticket.ok) {
    toast.error(ticket.error);
    return null;
  }

  const { uploadUrl, attachmentId, contentType } = ticket.data;

  let response: Response;
  try {
    response = await fetch(uploadUrl, {
      method: "PUT",
      body: file,
      // The signed type, which may differ from what the browser guessed.
      headers: { "Content-Type": contentType },
    });
  } catch {
    toast.error("Could not reach storage. Please try again.");
    return null;
  }

  if (!response.ok) {
    toast.error("Upload failed. Please try again.");
    return null;
  }

  const dimensions = isImage
    ? await measureDimensions(file)
    : { width: null, height: null };

  const confirmed = await confirmUploadAction({
    slug,
    attachmentId,
    taskId: taskId ?? null,
    width: dimensions.width,
    height: dimensions.height,
  });

  if (!confirmed.ok) {
    toast.error(confirmed.error);
    return null;
  }

  return {
    attachmentId,
    url: `/api/files/${encodeURIComponent(slug)}/${attachmentId}`,
    isImage,
  };
}

/**
 * Upload an image for embedding in a description or comment. Returns the
 * stable same-origin path to embed.
 */
export async function uploadImageFile(
  slug: string,
  file: File,
  taskId?: string | null,
): Promise<string | null> {
  if (!isAllowedImageMime(file.type)) {
    toast.error(
      "That file type is not supported. Use a JPEG, PNG, WebP or GIF.",
    );
    return null;
  }
  const uploaded = await uploadFile(slug, file, taskId);
  return uploaded?.url ?? null;
}
