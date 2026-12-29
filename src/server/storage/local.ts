import "server-only";
import { createReadStream, createWriteStream } from "node:fs";
import {
  copyFile,
  mkdir,
  open,
  readdir,
  rename,
  stat,
  statfs,
  unlink,
} from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { LocalStorageConfig } from "./config";
import { StorageError } from "./errors";

/**
 * Object storage on this server's disk.
 *
 * Same contract as the S3 module (keys in, bytes out) so nothing above it
 * cares which is in use. Keys are `workspaces/<id>/files/<uuid>.<ext>`, so the
 * folder is easy to browse and a single workspace's files can be deleted by
 * removing `workspaces/<id>`.
 *
 * Every path is resolved and checked to stay inside the root, so a crafted key
 * cannot escape it.
 */

export function resolveKeyPath(root: string, key: string): string {
  if (!key || key.includes("\0"))
    throw new StorageError("UNAVAILABLE", "bad key");
  const base = path.resolve(root);
  const full = path.resolve(base, key);
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw new StorageError("UNAVAILABLE", "key escapes the storage folder");
  }
  return full;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

/** Human-readable reason for a filesystem failure. Never includes file paths. */
export function explainLocalError(error: unknown): string {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "EACCES" || code === "EPERM")
    return "The app is not allowed to write to the uploads folder. Fix the folder's permissions (it must be writable by the app's user).";
  if (code === "ENOSPC") return "The disk is full.";
  if (code === "EROFS")
    return "The uploads folder is on a read-only filesystem.";
  if (code === "ENOENT")
    return "The uploads folder does not exist and could not be created.";
  return "The uploads folder could not be used.";
}

export async function ensureDir(root: string): Promise<void> {
  await mkdir(path.resolve(root), { recursive: true });
}

export async function writeLocal(
  config: LocalStorageConfig,
  key: string,
  body: Uint8Array,
): Promise<void> {
  const file = resolveKeyPath(config.dir, key);
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomUUID()}.part`;
  const handle = await open(tmp, "w");
  try {
    await handle.writeFile(body);
  } finally {
    await handle.close();
  }
  await rename(tmp, file);
}

/** Streams a request body to disk, enforcing an exact byte length. */
export async function writeLocalStream(
  config: LocalStorageConfig,
  key: string,
  source: NodeJS.ReadableStream,
  expectedBytes: number,
): Promise<void> {
  const file = resolveKeyPath(config.dir, key);
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomUUID()}.part`;
  let seen = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      seen += chunk.length;
      if (seen > expectedBytes) cb(new Error("too large"));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(source, counter, createWriteStream(tmp, { flags: "wx" }));
    if (seen !== expectedBytes) throw new Error("size mismatch");
    await rename(tmp, file);
  } catch (error) {
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
}

export async function statLocal(
  config: LocalStorageConfig,
  key: string,
): Promise<{ size: number; mtimeMs: number } | null> {
  try {
    const s = await stat(resolveKeyPath(config.dir, key));
    return s.isFile() ? { size: s.size, mtimeMs: s.mtimeMs } : null;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export async function readHeadLocal(
  config: LocalStorageConfig,
  key: string,
  bytes: number,
): Promise<Uint8Array | null> {
  let handle;
  try {
    handle = await open(resolveKeyPath(config.dir, key), "r");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return new Uint8Array(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

export function readStreamLocal(config: LocalStorageConfig, key: string) {
  return createReadStream(resolveKeyPath(config.dir, key));
}

export async function deleteLocal(
  config: LocalStorageConfig,
  key: string,
): Promise<void> {
  try {
    await unlink(resolveKeyPath(config.dir, key));
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function copyLocal(
  config: LocalStorageConfig,
  from: string,
  to: string,
): Promise<void> {
  const dest = resolveKeyPath(config.dir, to);
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(resolveKeyPath(config.dir, from), dest);
}

/** Every file under `prefix`, as keys. Skips in-flight `.part` files. */
export async function listLocal(
  config: LocalStorageConfig,
  prefix: string,
): Promise<{ key: string; size: number }[]> {
  const base = path.resolve(config.dir);
  const out: { key: string; size: number }[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && !entry.name.endsWith(".part")) {
        const key = path.relative(base, full).split(path.sep).join("/");
        if (key.startsWith(prefix))
          out.push({ key, size: (await stat(full)).size });
      }
    }
  }

  const start = prefix.includes("/")
    ? resolveKeyPath(config.dir, prefix.slice(0, prefix.lastIndexOf("/")))
    : base;
  await walk(start);
  return out;
}

export async function freeSpaceBytes(dir: string): Promise<number | null> {
  try {
    const s = await statfs(path.resolve(dir));
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}
