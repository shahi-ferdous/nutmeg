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
