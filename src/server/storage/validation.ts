import { env } from "../env";
import { StorageError } from "./errors";
import {
  ALLOWED_IMAGE_TYPES,
  EXTENSION_TO_MIME,
  isAllowedImageMime,
  sniffImageMime,
  type AllowedImageMime,
} from "./limits";

/**
 * Upload validation.
 *
 * Runs on the server before anything is signed. The client performs the same
 * checks for a fast error, but this is the authoritative pass — the client's
 * claims are never trusted.
 */

export type ValidatedImage = {
  mime: AllowedImageMime;
  /** Canonical extension derived from the MIME type, not from the filename. */
  extension: string;
  size: number;
};

export function extensionOf(filename: string): string | null {
  const index = filename.lastIndexOf(".");
  if (index <= 0 || index === filename.length - 1) return null;
  return filename.slice(index + 1).toLowerCase();
}

export function validateImageUpload(input: {
  filename: string;
  contentType: string;
  size: number;
}): ValidatedImage {
  const mime = input.contentType.trim().toLowerCase();

  if (!isAllowedImageMime(mime)) {
    throw new StorageError("UNSUPPORTED_TYPE");
  }

  if (!Number.isFinite(input.size) || input.size <= 0) {
    throw new StorageError("INVALID_UPLOAD");
  }

  if (input.size > env.MAX_UPLOAD_BYTES) {
    throw new StorageError("FILE_TOO_LARGE");
  }

  const extension = extensionOf(input.filename);
  if (!extension) {
    throw new StorageError("UNSUPPORTED_TYPE");
  }

  // The extension must agree with the declared type, so a `.png` cannot carry
  // `image/jpeg` (and vice versa).
  if (EXTENSION_TO_MIME[extension] !== mime) {
    throw new StorageError("UNSUPPORTED_TYPE");
  }

  return {
    mime,
    extension: ALLOWED_IMAGE_TYPES[mime],
    size: input.size,
  };
}

/**
 * Verify an object's leading bytes are really the image type that was declared.
 *
 * The browser uploads straight to R2, so this is the first point at which the
 * server can see any of the content. It is what stops "executable renamed to
 * .png" from being stored and later served.
 */
export function assertImageSignature(
  bytes: Uint8Array | null,
  declared: AllowedImageMime,
): void {
  if (!bytes || bytes.length === 0) throw new StorageError("INVALID_UPLOAD");
  const sniffed = sniffImageMime(bytes);
  if (!sniffed || sniffed !== declared) {
    throw new StorageError("INVALID_UPLOAD");
  }
}
