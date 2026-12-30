import { env } from "../env";
import { StorageError } from "./errors";
import {
  ALLOWED_DOCUMENT_TYPES,
  ALLOWED_IMAGE_TYPES,
  EXTENSION_TO_MIME,
  isAllowedDocumentExtension,
  isAllowedImageMime,
  matchesDocumentSignature,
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

export type ValidatedUpload = {
  kind: "image" | "document";
  /** Canonical MIME type, from our own table. */
  mime: string;
  /** Canonical extension. */
  extension: string;
  size: number;
};

/** The largest upload allowed for a file of this type. */
export function maxBytesFor(mime: string): number {
  return isAllowedImageMime(mime) ? env.MAX_UPLOAD_BYTES : env.MAX_FILE_BYTES;
}

/**
 * Validate an image or a document before anything is signed.
 *
 * Images keep their strict rule (declared type and extension must agree).
 * Documents are identified by extension alone, because browsers report
 * Office and CSV types inconsistently; the declared type is ignored and the
 * stored type comes from our table.
 */
export function validateUpload(input: {
  filename: string;
  contentType: string;
  size: number;
}): ValidatedUpload {
  const extension = extensionOf(input.filename);
  const declared = input.contentType.trim().toLowerCase();

  if (
    isAllowedImageMime(declared) ||
    (extension && EXTENSION_TO_MIME[extension])
  ) {
    const image = validateImageUpload({
      ...input,
      // A known image extension with a missing or generic type: use the
      // type the extension implies, then apply the usual checks.
      contentType: isAllowedImageMime(declared)
        ? declared
        : EXTENSION_TO_MIME[extension as string],
    });
    return { kind: "image", ...image };
  }

  if (!extension || !isAllowedDocumentExtension(extension)) {
    throw new StorageError("UNSUPPORTED_TYPE");
  }
  if (!Number.isFinite(input.size) || input.size <= 0) {
    throw new StorageError("INVALID_UPLOAD");
  }
  if (input.size > env.MAX_FILE_BYTES) {
    throw new StorageError("FILE_TOO_LARGE");
  }

  return {
    kind: "document",
    mime: ALLOWED_DOCUMENT_TYPES[extension].mime,
    extension,
    size: input.size,
  };
}

/**
 * Verify an uploaded object's leading bytes match the type it was stored
 * as: the image check for images, the container check for documents.
 */
export function assertFileSignature(
  bytes: Uint8Array | null,
  mime: string,
  extension: string,
): void {
  if (isAllowedImageMime(mime)) {
    assertImageSignature(bytes, mime);
    return;
  }
  if (!bytes || bytes.length === 0) throw new StorageError("INVALID_UPLOAD");
  if (!isAllowedDocumentExtension(extension)) {
    throw new StorageError("UNSUPPORTED_TYPE");
  }
  const { signature } = ALLOWED_DOCUMENT_TYPES[extension];
  if (!matchesDocumentSignature(bytes, signature)) {
    throw new StorageError("INVALID_UPLOAD");
  }
}
