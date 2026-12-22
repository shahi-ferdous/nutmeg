import "server-only";

/**
 * Structured logging for storage events.
 *
 * Never logs secrets, and never logs a full presigned URL — only the object key,
 * which is an internal identifier. Wired to `console` today; swap the body for
 * the project's logger or error-tracking service when one is added.
 */
export function logStorageEvent(
  event: string,
  fields: {
    workspaceId?: string;
    attachmentId?: string;
    key?: string;
    bytes?: number;
    error?: string;
  } = {},
): void {
  const level =
    event.endsWith("_failed") || event.includes("rejected") ? "warn" : "info";

  const line = JSON.stringify({ scope: "storage", event, ...fields });

  if (level === "warn") {
    console.warn(`[storage] ${line}`);
  } else {
    console.info(`[storage] ${line}`);
  }
}
