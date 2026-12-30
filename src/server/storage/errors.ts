/**
 * Errors raised by the storage layer.
 *
 * `code` is for logs and branching; `userMessage` is a curated, safe string
 * that may be shown to the user. SDK internals and credentials never appear in
 * either.
 */
export type StorageErrorCode =
  | "NOT_CONFIGURED"
  | "UNAVAILABLE"
  | "NOT_FOUND"
  | "PRESIGN_FAILED"
  | "DELETE_FAILED"
  | "UNSUPPORTED_TYPE"
  | "FILE_TOO_LARGE"
  | "INVALID_UPLOAD"
  | "QUOTA_EXCEEDED"
  | "UPLOAD_INCOMPLETE"
  | "NOT_READY"
  | "WORKSPACE_SUSPENDED";

const USER_MESSAGES: Record<StorageErrorCode, string> = {
  NOT_CONFIGURED:
    "File storage is not configured for this environment. Contact your administrator.",
  UNAVAILABLE:
    "File storage is temporarily unavailable. Please try again in a moment.",
  NOT_FOUND: "That file could not be found.",
  PRESIGN_FAILED: "Could not start the upload. Please try again.",
  DELETE_FAILED: "Could not delete the file. Please try again.",
  UNSUPPORTED_TYPE:
    "That file type is not supported. Attach an image (JPEG, PNG, WebP, GIF) or a PDF, Word, Excel, PowerPoint, OpenDocument, CSV, text or ZIP file.",
  FILE_TOO_LARGE: "That file is too large.",
  INVALID_UPLOAD: "That file's contents don't match its type.",
  QUOTA_EXCEEDED: "Your workspace has reached its storage limit.",
  UPLOAD_INCOMPLETE: "The upload did not finish. Please try again.",
  NOT_READY: "That file is still being processed.",
  WORKSPACE_SUSPENDED:
    "This workspace is suspended, so files cannot be changed right now.",
};

export class StorageError extends Error {
  readonly code: StorageErrorCode;
  readonly userMessage: string;

  constructor(code: StorageErrorCode, message?: string) {
    super(message ?? code);
    this.name = "StorageError";
    this.code = code;
    this.userMessage = USER_MESSAGES[code];
  }
}

export function isStorageError(error: unknown): error is StorageError {
  return error instanceof StorageError;
}
