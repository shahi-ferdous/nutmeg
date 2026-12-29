import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { StorageConfig } from "./config";
import {
  deleteLocal,
  ensureDir,
  explainLocalError,
  readHeadLocal,
  statLocal,
  writeLocal,
} from "./local";
import { buildS3Client } from "./r2";

export type ProbeStep = { step: string; ok: boolean; detail?: string };
export type ProbeResult = { ok: boolean; steps: ProbeStep[] };

/**
 * Turns an AWS SDK failure into something an operator can act on. Never
 * includes the credentials or the raw SDK message, which can echo request ids.
 */
export function explainStorageError(error: unknown): string {
  const e = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
    code?: string;
    cause?: { code?: string };
  };
  const name = e?.name ?? e?.Code ?? "";
  const status = e?.$metadata?.httpStatusCode;
  const code = e?.code ?? e?.cause?.code ?? "";

  if (name === "NoSuchBucket")
    return "The bucket does not exist in this account or region.";
  if (name === "InvalidAccessKeyId")
    return "The access key ID is not recognised by this provider.";
  if (name === "SignatureDoesNotMatch")
    return "The secret access key does not match the access key ID.";
  if (name === "AccessDenied" || status === 403)
    return "Access denied. The key needs read, write and delete permission on this bucket.";
  if (status === 301 || name === "PermanentRedirect")
    return "The bucket lives in a different region or endpoint. Check the region and endpoint.";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN")
    return "The endpoint host could not be found. Check the endpoint URL.";
  if (code === "ECONNREFUSED")
    return "Connection refused. Check the endpoint URL and port.";
  if (code === "ETIMEDOUT" || name === "TimeoutError")
    return "The endpoint did not respond in time.";
  if (
    code === "CERT_HAS_EXPIRED" ||
    String(code).startsWith("ERR_TLS") ||
    /CERT/.test(String(code))
  )
    return "TLS certificate problem when reaching the endpoint.";
  if (status === 404)
    return "Not found. Check the bucket name and path-style setting.";
  return "The storage provider rejected the request. Check the endpoint, bucket and credentials.";
}

/**
 * Exercises a candidate connection end to end (write, stat, ranged read,
 * delete) under a throwaway key. Used before a configuration is saved.
 */
export async function probeStorage(
  config: StorageConfig,
): Promise<ProbeResult> {
  if (config.kind === "local") return probeLocal(config);
  const steps: ProbeStep[] = [];
  const client = buildS3Client(config);
  const key = `_healthcheck/${crypto.randomUUID()}.txt`;
  const body = new TextEncoder().encode("nutmeg storage probe");
  const timeout = { abortSignal: AbortSignal.timeout(10_000) };

  async function run(step: string, fn: () => Promise<string | undefined>) {
    try {
      const detail = await fn();
      steps.push({ step, ok: true, detail });
      return true;
    } catch (error) {
      steps.push({ step, ok: false, detail: explainStorageError(error) });
      return false;
    }
  }

  try {
    const wrote = await run("write", async () => {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: body,
          ContentType: "text/plain",
          ContentLength: body.byteLength,
        }),
        timeout,
      );
      return undefined;
    });
    if (!wrote) return { ok: false, steps };

    await run("stat", async () => {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: config.bucket, Key: key }),
        timeout,
      );
      if ((head.ContentLength ?? 0) !== body.byteLength)
        throw new Error("size mismatch");
      return `${head.ContentLength} bytes`;
    });

    await run("read", async () => {
      const got = await client.send(
        new GetObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Range: "bytes=0-7",
        }),
        timeout,
      );
      const bytes = await got.Body?.transformToByteArray();
      if (!bytes?.length) throw new Error("empty");
      return `${bytes.length} bytes read`;
    });

    await run("delete", async () => {
      await client.send(
        new DeleteObjectCommand({ Bucket: config.bucket, Key: key }),
        timeout,
      );
      return undefined;
    });
  } finally {
    client.destroy();
  }

  return { ok: steps.every((s) => s.ok), steps };
}

async function probeLocal(
  config: Extract<StorageConfig, { kind: "local" }>,
): Promise<ProbeResult> {
  const steps: ProbeStep[] = [];
  const key = `_healthcheck/${crypto.randomUUID()}.txt`;
  const body = new TextEncoder().encode("nutmeg storage probe");

  async function run(step: string, fn: () => Promise<string | undefined>) {
    try {
      steps.push({ step, ok: true, detail: await fn() });
      return true;
    } catch (error) {
      steps.push({ step, ok: false, detail: explainLocalError(error) });
      return false;
    }
  }

  if (
    !(await run("folder", async () => {
      await ensureDir(config.dir);
      return undefined;
    }))
  )
    return { ok: false, steps };
  if (
    !(await run("write", async () => {
      await writeLocal(config, key, body);
      return undefined;
    }))
  )
    return { ok: false, steps };
  await run("stat", async () => {
    const s = await statLocal(config, key);
    if (s?.size !== body.byteLength) throw new Error("size mismatch");
    return `${s.size} bytes`;
  });
  await run("read", async () => {
    const head = await readHeadLocal(config, key, 8);
    if (!head?.length) throw new Error("empty");
    return `${head.length} bytes read`;
  });
  await run("delete", async () => {
    await deleteLocal(config, key);
    if (await statLocal(config, key)) throw new Error("still present");
    return undefined;
  });
  return { ok: steps.every((x) => x.ok), steps };
}
