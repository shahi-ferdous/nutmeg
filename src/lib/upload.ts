"use client";

import { toast } from "sonner";
import {
  confirmUploadAction,
  createUploadTicketAction,
} from "@/server/actions/storage";
import {
  DEFAULT_MAX_IMAGE_BYTES,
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

/**
 * Upload an image: validate locally, PUT it straight to R2 with a presigned
 * URL, then confirm so the workspace quota is updated exactly once.
 *
 * Returns the stable same-origin path to embed in a task description. The
 * server mints a fresh presigned URL whenever that path is requested.
 */
export async function uploadImageFile(
  slug: string,
  file: File,
  taskId?: string | null,
): Promise<string | null> {
  // Local pre-checks so obvious mistakes never reach the network. The server
  // repeats and owns these checks.
  if (!isAllowedImageMime(file.type)) {
    toast.error(
      "That file type is not supported. Use a JPEG, PNG, WebP or GIF.",
    );
    return null;
  }
  if (file.size <= 0) {
    toast.error("That file is empty.");
    return null;
  }
  if (file.size > DEFAULT_MAX_IMAGE_BYTES) {
    toast.error(
      `Images must be under ${Math.round(DEFAULT_MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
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

  const { uploadUrl, attachmentId } = ticket.data;

  let response: Response;
  try {
    response = await fetch(uploadUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type },
    });
  } catch {
    toast.error("Could not reach storage. Please try again.");
    return null;
  }

  if (!response.ok) {
    toast.error("Upload failed. Please try again.");
    return null;
  }

  const dimensions = await measureDimensions(file);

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

  return `/api/files/${encodeURIComponent(slug)}/${attachmentId}`;
}
