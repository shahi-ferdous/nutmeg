import "server-only";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../env";
import { resolveStorageConfig, type StorageConfig } from "./config";
import { StorageError } from "./errors";
import { PRESIGN_PUT_TTL_SECONDS } from "./limits";

/**
 * The only module that talks to Cloudflare R2.
 *
 * Everything is S3-compatible and private: the bucket is never public and the
 * credentials never leave this process. Callers pass object keys and get back
 * presigned URLs, so no R2 detail leaks into routes, services or components.
 */

/** One live S3 client per distinct connection; rebuilt when the config changes. */
let cached: { fingerprint: string; client: S3Client } | null = null;

export function buildS3Client(config: StorageConfig): S3Client {
  return new S3Client({
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

async function active(): Promise<{ client: S3Client; bucket: string }> {
  const config = await resolveStorageConfig();
  if (!config) throw new StorageError("NOT_CONFIGURED");
  const fingerprint = JSON.stringify([
    config.endpoint,
    config.region,
    config.bucket,
    config.accessKeyId,
    config.secretAccessKey,
    config.forcePathStyle,
  ]);
  if (!cached || cached.fingerprint !== fingerprint) {
    cached = { fingerprint, client: buildS3Client(config) };
  }
  return { client: cached.client, bucket: config.bucket };
}

export async function assertStorageConfigured(): Promise<void> {
  if (!(await resolveStorageConfig())) throw new StorageError("NOT_CONFIGURED");
}

/** True when the deployment has a usable connection, without throwing. */
export async function storageConfigured(): Promise<boolean> {
  return (await resolveStorageConfig()) !== null;
}

function isNotFound(error: unknown): boolean {
  const name = (error as { name?: string })?.name;
  const status = (error as { $metadata?: { httpStatusCode?: number } })
    ?.$metadata?.httpStatusCode;
  return (
    name === "NoSuchKey" ||
    name === "NotFound" ||
    name === "NoSuchBucket" ||
    status === 404
  );
}

/**
 * Object key for an upload. Contains no user input: the original filename is
 * metadata only, and the extension is derived from the validated MIME type.
 */
export function buildObjectKey(workspaceId: string, extension: string): string {
  return `workspaces/${workspaceId}/files/${crypto.randomUUID()}.${extension}`;
}

/** True when `key` belongs to `workspaceId`; guards against key injection. */
export function keyBelongsToWorkspace(
  key: string,
  workspaceId: string,
): boolean {
  return key.startsWith(`workspaces/${workspaceId}/`) && !key.includes("..");
}

export type ObjectMetadata = {
  size: number;
  contentType: string | null;
  etag: string | null;
};

/** Short-lived URL the browser PUTs the file to. Bytes never touch the server. */
export async function generateUploadUrl(
  key: string,
  contentType: string,
  contentLength: number,
  ttl: number = PRESIGN_PUT_TTL_SECONDS,
): Promise<string> {
  const { client, bucket } = await active();
  try {
    return await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: contentLength,
      }),
      { expiresIn: ttl },
    );
  } catch (error) {
    throw new StorageError("PRESIGN_FAILED", String(error));
  }
}

/** Short-lived URL for reading one private object. */
export async function generateDownloadUrl(
  key: string,
  options: { filename?: string; ttl?: number } = {},
): Promise<string> {
  const { client, bucket } = await active();
  try {
    return await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        // Object keys are UUIDs and never reused, so the browser may cache the
        // bytes indefinitely. Set at read time so no client header is needed.
        ResponseCacheControl: "private, max-age=31536000, immutable",
        ...(options.filename
          ? {
              ResponseContentDisposition: `inline; filename="${options.filename.replace(/"/g, "")}"`,
            }
          : {}),
      }),
      { expiresIn: options.ttl ?? env.STORAGE_PRESIGN_GET_TTL },
    );
  } catch (error) {
    throw new StorageError("PRESIGN_FAILED", String(error));
  }
}

/** Server-side write. Not used for user uploads, which go straight to R2. */
export async function putObject(
  key: string,
  body: Uint8Array,
  contentType: string,
): Promise<void> {
  const { client, bucket } = await active();
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ContentLength: body.byteLength,
      }),
    );
  } catch (error) {
    throw new StorageError("UNAVAILABLE", String(error));
  }
}

export async function headObject(key: string): Promise<ObjectMetadata | null> {
  const { client, bucket } = await active();
  try {
    const result = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    return {
      size: result.ContentLength ?? 0,
      contentType: result.ContentType ?? null,
      etag: result.ETag?.replace(/"/g, "") ?? null,
    };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw new StorageError("UNAVAILABLE", String(error));
  }
}

export async function objectExists(key: string): Promise<boolean> {
  return (await headObject(key)) !== null;
}

/** First bytes of an object, used to verify an image's magic number. */
export async function getObjectHead(
  key: string,
  bytes = 16,
): Promise<Uint8Array | null> {
  const { client, bucket } = await active();
  try {
    const result = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        Range: `bytes=0-${Math.max(bytes - 1, 0)}`,
      }),
    );
    if (!result.Body) return null;
    return await result.Body.transformToByteArray();
  } catch (error) {
    if (isNotFound(error)) return null;
    throw new StorageError("UNAVAILABLE", String(error));
  }
}

/** Idempotent: a missing object is treated as already deleted. */
export async function deleteObject(key: string): Promise<void> {
  const { client, bucket } = await active();
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (error) {
    if (isNotFound(error)) return;
    throw new StorageError("DELETE_FAILED", String(error));
  }
}

export type ListedObject = { key: string; size: number };

/**
 * List objects under a prefix. Used by the reconciliation job only — never by
 * application screens, which read from the database.
 */
export async function listObjects(
  prefix: string,
  continuationToken?: string,
): Promise<{ objects: ListedObject[]; nextToken: string | null }> {
  const { client, bucket } = await active();
  try {
    const result = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      }),
    );
    return {
      objects: (result.Contents ?? []).map((item) => ({
        key: item.Key ?? "",
        size: item.Size ?? 0,
      })),
      nextToken: result.IsTruncated
        ? (result.NextContinuationToken ?? null)
        : null,
    };
  } catch (error) {
    throw new StorageError("UNAVAILABLE", String(error));
  }
}

/** Present for completeness. Never used to re-organise a file. */
export async function copyObject(
  fromKey: string,
  toKey: string,
): Promise<void> {
  const { client, bucket } = await active();
  try {
    await client.send(
      new CopyObjectCommand({
        Bucket: bucket,
        CopySource: `${bucket}/${fromKey}`,
        Key: toKey,
      }),
    );
  } catch (error) {
    throw new StorageError("UNAVAILABLE", String(error));
  }
}
