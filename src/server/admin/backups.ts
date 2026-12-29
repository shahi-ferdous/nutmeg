import "server-only";
import { readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { UserError } from "@/server/errors";

/**
 * Database backups, as seen from the web app.
 *
 * The app never runs pg_dump and never holds database-owner credentials. The
 * `backup` service does the dumping and shares a folder with the app: the app
 * drops a `.request` marker to ask for a backup, lists the finished files, and
 * streams them to an elevated platform admin. See scripts/backup.sh.
 */

const NAME = /^nutmeg-(manual-)?\d{8}-\d{6}\.sql\.gz$/;
const AGENT_FRESH_MS = 45_000;

export type BackupFile = {
  name: string;
  kind: "manual" | "scheduled";
  sizeBytes: number;
  createdAt: Date;
};

export type BackupStatus = {
  /** The backup service is running and sharing the folder. */
  agentAvailable: boolean;
  /** A requested backup that has not started yet. */
  pending: boolean;
  lastResult: { ok: boolean; at: string; detail: string } | null;
  files: BackupFile[];
  dir: string;
};

export function isBackupName(name: string): boolean {
  return NAME.test(name);
}

export function backupPath(name: string): string {
  if (!isBackupName(name)) throw new UserError("Unknown backup.");
  return path.join(env.BACKUP_DIR, name);
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

export async function getBackupStatus(): Promise<BackupStatus> {
  const dir = env.BACKUP_DIR;
  let agentAvailable = false;
  try {
    const beat = await stat(path.join(dir, ".agent"));
    agentAvailable = Date.now() - beat.mtimeMs < AGENT_FRESH_MS;
  } catch {
    agentAvailable = false;
  }

  let files: BackupFile[] = [];
  try {
    const names = (await readdir(dir)).filter(isBackupName);
    files = (
      await Promise.all(
        names.map(async (name) => {
          const s = await stat(path.join(dir, name));
          return {
            name,
            kind: name.startsWith("nutmeg-manual-") ? "manual" : "scheduled",
            sizeBytes: s.size,
            createdAt: new Date(s.mtimeMs),
          } satisfies BackupFile;
        }),
      )
    ).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  } catch {
    files = [];
  }

  let lastResult: BackupStatus["lastResult"] = null;
  try {
    const [state, at, detail] = (
      await readFile(path.join(dir, ".last-result"), "utf8")
    )
      .trim()
      .split("\t");
    if (state && at)
      lastResult = { ok: state === "ok", at, detail: detail ?? "" };
  } catch {
    lastResult = null;
  }

  return {
    agentAvailable,
    pending: await exists(path.join(dir, ".request")),
    lastResult,
    files,
    dir,
  };
}

/** Asks the backup service for a dump right now. */
export async function requestBackup(): Promise<void> {
  const status = await getBackupStatus();
  if (!status.agentAvailable) {
    throw new UserError(
      "The backup service is not running. On a Docker install, start it with `docker compose up -d backup`.",
    );
  }
  if (status.pending) throw new UserError("A backup is already queued.");
  await writeFile(
    path.join(env.BACKUP_DIR, ".request"),
    new Date().toISOString(),
  );
}

export async function deleteBackup(name: string): Promise<void> {
  await unlink(backupPath(name)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}
