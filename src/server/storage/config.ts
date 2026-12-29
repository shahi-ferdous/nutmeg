import "server-only";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/server/crypto";
import { db } from "@/server/db";
import { platformSetting } from "@/server/db/schema";
import { env } from "@/server/env";

/**
 * Where the object-storage connection comes from.
 *
 * Precedence: a configuration saved in the operator panel wins; otherwise the
 * `R2_*` / `S3_*` environment variables (which is how every install worked
 * before the panel existed, so nothing changes for them).
 */
export type S3StorageConfig = {
  kind: "s3";
  source: "admin" | "env";
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

/** Files on this server's disk. The folder comes from the deployment. */
export type LocalStorageConfig = {
  kind: "local";
  source: "admin" | "env";
  dir: string;
};

export type StorageConfig = S3StorageConfig | LocalStorageConfig;

/** The non-secret shape stored in `platform_setting.value` (key `storage`). */
export type StoredStorageSetting =
  | { provider: "local" }
  | {
      provider: string;
      endpoint: string;
      region: string;
      bucket: string;
      accessKeyId: string;
      /** Encrypted with `encryptSecret`. Never leaves the server. */
      secretAccessKeyEnc: string;
      forcePathStyle: boolean;
    };

export function localStorageConfig(
  source: "admin" | "env",
): LocalStorageConfig {
  return { kind: "local", source, dir: env.LOCAL_STORAGE_DIR };
}

export const STORAGE_SETTING_KEY = "storage";

/** The connection described by environment variables, if complete. */
export function envStorageConfig(): StorageConfig | null {
  if (env.STORAGE_DRIVER === "local") return localStorageConfig("env");
  const endpoint =
    env.R2_ENDPOINT ??
    (env.R2_ACCOUNT_ID
      ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : undefined);
  if (
    !endpoint ||
    !env.R2_ACCESS_KEY_ID ||
    !env.R2_SECRET_ACCESS_KEY ||
    !env.R2_BUCKET
  ) {
    return null;
  }
  return {
    kind: "s3",
    source: "env",
    endpoint,
    region: env.S3_REGION,
    bucket: env.R2_BUCKET,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  };
}

export type StorageResolution =
  | { status: "ok"; config: StorageConfig }
  | { status: "unconfigured" }
  /** A saved setting exists but cannot be used (e.g. BETTER_AUTH_SECRET changed). */
  | { status: "broken"; reason: string };

const CACHE_MS = 15_000;
let cached: { at: number; value: StorageResolution } | null = null;

/** Call after the stored setting changes so this process sees it at once. */
export function invalidateStorageConfig(): void {
  cached = null;
}

async function readStoredSetting(): Promise<StoredStorageSetting | null> {
  const [row] = await db
    .select({ value: platformSetting.value })
    .from(platformSetting)
    .where(eq(platformSetting.key, STORAGE_SETTING_KEY))
    .limit(1);
  return (row?.value as StoredStorageSetting | undefined) ?? null;
}

export async function resolveStorage(): Promise<StorageResolution> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;

  let value: StorageResolution;
  try {
    const stored = await readStoredSetting();
    if (stored) {
      try {
        if (stored.provider === "local" || !("secretAccessKeyEnc" in stored)) {
          cached = {
            at: Date.now(),
            value: { status: "ok", config: localStorageConfig("admin") },
          };
          return cached.value;
        }
        value = {
          status: "ok",
          config: {
            kind: "s3",
            source: "admin",
            endpoint: stored.endpoint,
            region: stored.region,
            bucket: stored.bucket,
            accessKeyId: stored.accessKeyId,
            secretAccessKey: decryptSecret(stored.secretAccessKeyEnc),
            forcePathStyle: stored.forcePathStyle,
          },
        };
      } catch {
        value = {
          status: "broken",
          reason:
            "The saved storage secret can no longer be decrypted (BETTER_AUTH_SECRET changed). Enter the secret key again in the operator panel.",
        };
      }
    } else {
      const fromEnv = envStorageConfig();
      value = fromEnv
        ? { status: "ok", config: fromEnv }
        : { status: "unconfigured" };
    }
  } catch (error) {
    // The settings table is unreadable (e.g. mid-migration). Fall back to the
    // environment rather than taking uploads down.
    console.error("[storage] could not read stored settings", error);
    const fromEnv = envStorageConfig();
    value = fromEnv
      ? { status: "ok", config: fromEnv }
      : { status: "unconfigured" };
  }

  cached = { at: Date.now(), value };
  return value;
}

/** The active connection, or null when storage is not usable. */
export async function resolveStorageConfig(): Promise<StorageConfig | null> {
  const resolution = await resolveStorage();
  return resolution.status === "ok" ? resolution.config : null;
}
