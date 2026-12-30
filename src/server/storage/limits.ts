/**
 * Single source of truth for storage and plan limits.
 *
 * This module is intentionally dependency-free: the Drizzle schema imports it
 * for column defaults, and drizzle-kit loads the schema in a plain Node process.
 *
 * Size convention: all internal accounting is in **bytes**, and "GB" in the UI
 * means binary GiB (1024³). `formatBytes()` renders these values.
 */

export const BYTES_PER_GIB = 1024 ** 3;

function readNonNegativeInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer (got "${raw}")`);
  }
  return value;
}

/**
 * Attachment quota granted to each NEW workspace, in bytes. Set
 * `WORKSPACE_STORAGE_LIMIT_BYTES` to change it (default 10 GiB). Existing
 * workspaces keep the value stored in `workspace.storage_limit_bytes`.
 */
export const DEFAULT_WORKSPACE_STORAGE_BYTES = readNonNegativeInt(
  "WORKSPACE_STORAGE_LIMIT_BYTES",
  10 * BYTES_PER_GIB,
);

/**
 * Maximum members per workspace (the owner counts as a member). Set
 * `MAX_MEMBERS_PER_WORKSPACE` to change it; `0` (the default) means unlimited.
 */
export const MAX_MEMBERS_PER_WORKSPACE = readNonNegativeInt(
  "MAX_MEMBERS_PER_WORKSPACE",
  0,
);

/** True when a workspace with `count` members cannot take another. */
export function isAtMemberLimit(count: number): boolean {
  return MAX_MEMBERS_PER_WORKSPACE > 0 && count >= MAX_MEMBERS_PER_WORKSPACE;
}

/** Default per-image ceiling; overridable via MAX_UPLOAD_BYTES. */
export const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Allowed image types mapped to the canonical extension we store.
 * SVG is deliberately absent: it is an XSS vector when served inline.
 */
export const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;

export type AllowedImageMime = keyof typeof ALLOWED_IMAGE_TYPES;

/** Extensions accepted from the client, mapped back to their canonical MIME. */
export const EXTENSION_TO_MIME: Record<string, AllowedImageMime> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

/** Default per-document ceiling (PDF, Office files…); overridable via MAX_FILE_BYTES. */
export const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024;

/**
 * How the server recognises a document from its first bytes:
 * - `pdf`: starts with `%PDF-`
 * - `zip`: a ZIP container (docx, xlsx, pptx, odt, ods, odp, zip)
 * - `ole`: the legacy Office container (doc, xls, ppt)
 * - `rtf`: starts with `{\rtf`
 * - `text`: plain text, i.e. no NUL bytes (txt, csv, md)
 */
export type DocumentSignature = "pdf" | "zip" | "ole" | "rtf" | "text";

/**
 * Documents that can be attached to a task, by extension. The MIME type is
 * taken from this table, never from the browser: browsers disagree about
 * Office and CSV types (and often send none at all).
 *
 * HTML, SVG, scripts and executables are deliberately absent. Documents are
 * always served as downloads, never rendered inline.
 */
export const ALLOWED_DOCUMENT_TYPES = {
  pdf: { mime: "application/pdf", signature: "pdf" },
  doc: { mime: "application/msword", signature: "ole" },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    signature: "zip",
  },
  xls: { mime: "application/vnd.ms-excel", signature: "ole" },
  xlsx: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    signature: "zip",
  },
  ppt: { mime: "application/vnd.ms-powerpoint", signature: "ole" },
  pptx: {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    signature: "zip",
  },
  odt: { mime: "application/vnd.oasis.opendocument.text", signature: "zip" },
  ods: {
    mime: "application/vnd.oasis.opendocument.spreadsheet",
    signature: "zip",
  },
  odp: {
    mime: "application/vnd.oasis.opendocument.presentation",
    signature: "zip",
  },
  rtf: { mime: "application/rtf", signature: "rtf" },
  csv: { mime: "text/csv", signature: "text" },
  txt: { mime: "text/plain", signature: "text" },
  md: { mime: "text/markdown", signature: "text" },
  log: { mime: "text/plain", signature: "text" },
  zip: { mime: "application/zip", signature: "zip" },
} as const satisfies Record<
  string,
  { mime: string; signature: DocumentSignature }
>;

export type DocumentExtension = keyof typeof ALLOWED_DOCUMENT_TYPES;

export function isAllowedDocumentExtension(
  value: string,
): value is DocumentExtension {
  return Object.prototype.hasOwnProperty.call(ALLOWED_DOCUMENT_TYPES, value);
}

/** For `<input type="file" accept>`: every image and document we take. */
export const ACCEPTED_FILE_INPUT = [
  ...Object.keys(ALLOWED_IMAGE_TYPES),
  ...Object.keys(EXTENSION_TO_MIME).map((ext) => `.${ext}`),
  ...Object.keys(ALLOWED_DOCUMENT_TYPES).map((ext) => `.${ext}`),
].join(",");

/** A short, human list of the document types, for error messages. */
export const DOCUMENT_TYPES_LABEL =
  "PDF, Word, Excel, PowerPoint, OpenDocument, CSV, text or ZIP";

/** Images are shown inline; everything else is offered as a download. */
export function isInlineImageMime(value: string): boolean {
  return isAllowedImageMime(value);
}

/**
 * A `Content-Disposition` header value that is safe for any filename: an
 * ASCII fallback plus the RFC 5987 UTF-8 form, with quotes and line breaks
 * removed so the header can't be split.
 */
export function contentDisposition(
  kind: "inline" | "attachment",
  filename: string,
): string {
  const cleaned = filename.replace(/[\r\n"\\]/g, "").trim() || "file";
  const fallback = cleaned.replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(cleaned).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/** How long a browser has to complete a presigned PUT. */
export const PRESIGN_PUT_TTL_SECONDS = 300;

/** How long a presigned GET stays valid; refreshed on every view. */
export const DEFAULT_PRESIGN_GET_TTL_SECONDS = 3600;

/**
 * How long a quota reservation is held while an upload is in flight. After
 * this, the reservation is reclaimed so an abandoned upload cannot block the
 * workspace forever.
 */
export const RESERVATION_TTL_MS = 15 * 60 * 1000;

export function isAllowedImageMime(value: string): value is AllowedImageMime {
  return Object.prototype.hasOwnProperty.call(ALLOWED_IMAGE_TYPES, value);
}

/** Percentage of quota at which the UI starts warning. */
export const STORAGE_WARN_PERCENT = 80;

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.slice(start, end));
}

/**
 * Identify an image from its leading bytes. Used at upload confirmation to
 * reject a non-image payload that merely claimed an image content type.
 */
export function sniffImageMime(bytes: Uint8Array): AllowedImageMime | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 6) {
    const header = ascii(bytes, 0, 6);
    if (header === "GIF87a" || header === "GIF89a") return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * Check a document's leading bytes against the container its extension
 * implies. This is not a full parse, but it stops a renamed executable or
 * HTML page from being stored as a "PDF".
 */
export function matchesDocumentSignature(
  bytes: Uint8Array,
  signature: DocumentSignature,
): boolean {
  switch (signature) {
    case "pdf":
      return bytes.length >= 5 && ascii(bytes, 0, 5) === "%PDF-";
    case "zip":
      // Local file header, or the end-of-central-directory of an empty zip.
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
          (bytes[2] === 0x05 && bytes[3] === 0x06))
      );
    case "ole":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0xd0 &&
        bytes[1] === 0xcf &&
        bytes[2] === 0x11 &&
        bytes[3] === 0xe0 &&
        bytes[4] === 0xa1 &&
        bytes[5] === 0xb1 &&
        bytes[6] === 0x1a &&
        bytes[7] === 0xe1
      );
    case "rtf":
      return bytes.length >= 5 && ascii(bytes, 0, 5) === "{\\rtf";
    case "text":
      return bytes.length > 0 && !bytes.includes(0);
  }
}
