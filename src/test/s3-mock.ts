import { vi } from "vitest";

/**
 * In-memory stand-in for Cloudflare R2.
 *
 * Tests mock `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` with
 * these exports, so the entire storage layer runs with no network access. The
 * "browser PUT" is simulated by calling `putDirect()`.
 */

export type StoredObject = { body: Uint8Array; contentType: string };

export const store = new Map<string, StoredObject>();

export function resetS3Mock(): void {
  store.clear();
  getSignedUrlMock.mockClear();
}

/** Simulates the browser uploading straight to R2. */
export function putDirect(
  key: string,
  body: Uint8Array,
  contentType: string,
): void {
  store.set(key, { body, contentType });
}

class Command {
  constructor(public input: Record<string, unknown> = {}) {}
}

export class PutObjectCommand extends Command {}
export class GetObjectCommand extends Command {}
export class HeadObjectCommand extends Command {}
export class DeleteObjectCommand extends Command {}
export class ListObjectsV2Command extends Command {}
export class CopyObjectCommand extends Command {}

function notFoundError(): Error {
  const error = new Error("NoSuchKey") as Error & {
    $metadata?: { httpStatusCode: number };
  };
  error.name = "NoSuchKey";
  error.$metadata = { httpStatusCode: 404 };
  return error;
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string") return new TextEncoder().encode(value);
  return new Uint8Array();
}

function applyRange(body: Uint8Array, range: string): Uint8Array {
  const match = /bytes=(\d+)-(\d+)/.exec(range);
  if (!match) return body;
  return body.slice(Number(match[1]), Number(match[2]) + 1);
}

export class S3Client {
  constructor(public config: Record<string, unknown> = {}) {}

  destroy(): void {}

  async send(command: Command): Promise<unknown> {
    const input = command.input as Record<string, string | undefined>;

    if (command instanceof PutObjectCommand) {
      store.set(input.Key!, {
        body: toBytes(input.Body),
        contentType: input.ContentType ?? "application/octet-stream",
      });
      return {};
    }

    if (command instanceof HeadObjectCommand) {
      const object = store.get(input.Key!);
      if (!object) throw notFoundError();
      return {
        ContentLength: object.body.byteLength,
        ContentType: object.contentType,
        ETag: `"etag-${object.body.byteLength}"`,
      };
    }

    if (command instanceof GetObjectCommand) {
      const object = store.get(input.Key!);
      if (!object) throw notFoundError();
      const bytes = input.Range
        ? applyRange(object.body, input.Range)
        : object.body;
      return {
        Body: { transformToByteArray: async () => bytes },
        ContentLength: bytes.byteLength,
        ContentType: object.contentType,
      };
    }

    if (command instanceof DeleteObjectCommand) {
      store.delete(input.Key!);
      return {};
    }

    if (command instanceof ListObjectsV2Command) {
      const prefix = input.Prefix ?? "";
      const keys = [...store.keys()].filter((key) => key.startsWith(prefix));
      return {
        Contents: keys.map((key) => ({
          Key: key,
          Size: store.get(key)!.body.byteLength,
        })),
        IsTruncated: false,
      };
    }

    if (command instanceof CopyObjectCommand) {
      const source = (input.CopySource ?? "").split("/").slice(1).join("/");
      const object = store.get(source);
      if (object) store.set(input.Key!, object);
      return {};
    }

    throw new Error(`s3 mock: unhandled ${command.constructor.name}`);
  }
}

export const getSignedUrlMock = vi.fn(
  async (
    _client: unknown,
    command: Command,
    options: { expiresIn?: number } = {},
  ) => {
    const input = command.input as Record<string, string | undefined>;
    const operation =
      command instanceof PutObjectCommand
        ? "PUT"
        : command instanceof DeleteObjectCommand
          ? "DELETE"
          : command instanceof HeadObjectCommand
            ? "HEAD"
            : "GET";

    const params = new URLSearchParams({
      "x-mock-operation": operation,
      "x-mock-expires": String(options.expiresIn ?? ""),
    });
    if (input.ResponseContentDisposition) {
      params.set(
        "response-content-disposition",
        input.ResponseContentDisposition,
      );
    }

    return `https://r2.test/${input.Bucket}/${input.Key}?${params.toString()}`;
  },
);

export const getSignedUrl = getSignedUrlMock;

/** The object shape returned by `vi.mock("@aws-sdk/client-s3", ...)`. */
export const s3Module = {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  CopyObjectCommand,
};

export const presignerModule = { getSignedUrl: getSignedUrlMock };
