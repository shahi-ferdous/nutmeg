import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/server/crypto";
import { platformSetting } from "@/server/db/schema";
import { withPlatformAdmin } from "@/server/db/tenant";
import { UserError } from "@/server/errors";
import {
  STORAGE_SETTING_KEY,
  invalidateStorageConfig,
  localStorageConfig,
  type S3StorageConfig,
  type StoredStorageSetting,
} from "@/server/storage/config";
import { probeStorage, type ProbeResult } from "@/server/storage/probe";

const s3Input = z.object({
  provider: z.enum(["r2", "s3", "minio", "b2", "other"]),
  endpoint: z
    .string()
    .trim()
    .url("Enter the endpoint as a full URL, e.g. https://…")
    .refine(
      (v) => /^https?:\/\//.test(v),
      "Endpoint must start with http:// or https://",
    )
    .transform((v) => v.replace(/\/+$/, "")),
  region: z.string().trim().min(1).max(64).default("auto"),
  bucket: z
    .string()
    .trim()
    .min(3, "Bucket names are at least 3 characters")
    .max(63)
    .regex(/^[a-z0-9][a-z0-9.\-_]*$/i, "Bucket name has invalid characters"),
  accessKeyId: z.string().trim().min(1, "Enter the access key ID").max(256),
  /** Empty means "keep the saved secret". */
  secretAccessKey: z.string().max(512).default(""),
  forcePathStyle: z.boolean().default(false),
});

/** Files on this server's disk: nothing to enter, the folder is set by the deployment. */
const localInput = z.object({ provider: z.literal("local") });

export const storageConfigInput = z.discriminatedUnion("provider", [
  s3Input,
  localInput,
]);
export type StorageConfigInput = z.infer<typeof storageConfigInput>;

/** Non-secret view of the saved configuration, for the form. */
export type SavedStorageView =
  | { provider: "local" }
  | (Omit<
      Extract<StoredStorageSetting, { endpoint: string }>,
      "secretAccessKeyEnc"
    > & {
      hasSecret: true;
    });

async function readSetting(
  adminUserId: string,
): Promise<StoredStorageSetting | null> {
  return withPlatformAdmin(adminUserId, async (tx) => {
    const [r] = await tx
      .select({ value: platformSetting.value })
      .from(platformSetting)
      .where(eq(platformSetting.key, STORAGE_SETTING_KEY))
      .limit(1);
    return (r?.value as StoredStorageSetting | undefined) ?? null;
  });
}

export async function getSavedStorageView(
  adminUserId: string,
): Promise<SavedStorageView | null> {
  const row = await readSetting(adminUserId);
  if (!row) return null;
  if (row.provider === "local" || !("secretAccessKeyEnc" in row)) {
    return { provider: "local" };
  }
  const { secretAccessKeyEnc: _omit, ...rest } = row;
  void _omit;
  return { ...rest, hasSecret: true };
}

async function savedSecret(adminUserId: string): Promise<string | null> {
  const row = await readSetting(adminUserId);
  return row && "secretAccessKeyEnc" in row ? row.secretAccessKeyEnc : null;
}

async function toCandidate(
  adminUserId: string,
  input: Extract<StorageConfigInput, { endpoint: string }>,
): Promise<{ config: S3StorageConfig; enc: string }> {
  let enc: string;
  let secret = input.secretAccessKey;
  if (secret) {
    enc = encryptSecret(secret);
  } else {
    const existing = await savedSecret(adminUserId);
    if (!existing) throw new UserError("Enter the secret access key.");
    try {
      secret = decryptSecret(existing);
    } catch {
      throw new UserError(
        "The saved secret can no longer be read. Enter the secret access key again.",
      );
    }
    enc = existing;
  }
  return {
    enc,
    config: {
      kind: "s3",
      source: "admin",
      endpoint: input.endpoint,
      region: input.region,
      bucket: input.bucket,
      accessKeyId: input.accessKeyId,
      secretAccessKey: secret,
      forcePathStyle: input.forcePathStyle,
    },
  };
}

export async function testStorageConfig(
  adminUserId: string,
  input: StorageConfigInput,
): Promise<ProbeResult> {
  if (input.provider === "local")
    return probeStorage(localStorageConfig("admin"));
  const { config } = await toCandidate(adminUserId, input);
  return probeStorage(config);
}

async function upsert(adminUserId: string, value: StoredStorageSetting) {
  await withPlatformAdmin(adminUserId, (tx) =>
    tx
      .insert(platformSetting)
      .values({ key: STORAGE_SETTING_KEY, value, updatedBy: adminUserId })
      .onConflictDoUpdate({
        target: platformSetting.key,
        set: { value, updatedBy: adminUserId, updatedAt: new Date() },
      }),
  );
  invalidateStorageConfig();
}

/** Saves only a configuration that passes the probe. */
export async function saveStorageConfig(
  adminUserId: string,
  input: StorageConfigInput,
): Promise<ProbeResult> {
  if (input.provider === "local") {
    const result = await probeStorage(localStorageConfig("admin"));
    if (result.ok) await upsert(adminUserId, { provider: "local" });
    return result;
  }
  const { config, enc } = await toCandidate(adminUserId, input);
  const result = await probeStorage(config);
  if (!result.ok) return result;
  await upsert(adminUserId, {
    provider: input.provider,
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKeyEnc: enc,
    forcePathStyle: config.forcePathStyle,
  });
  return result;
}

export async function clearStorageConfig(adminUserId: string): Promise<void> {
  await withPlatformAdmin(adminUserId, (tx) =>
    tx
      .delete(platformSetting)
      .where(eq(platformSetting.key, STORAGE_SETTING_KEY)),
  );
  invalidateStorageConfig();
}
