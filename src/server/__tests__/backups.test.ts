import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  backupPath,
  deleteBackup,
  getBackupStatus,
  isBackupName,
  requestBackup,
} from "@/server/admin/backups";
import { env } from "@/server/env";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "nutmeg-bk-"));
  (env as { BACKUP_DIR: string }).BACKUP_DIR = dir;
});
afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe("backup names", () => {
  it("accepts only the files the backup service writes", () => {
    expect(isBackupName("nutmeg-20261229-151239.sql.gz")).toBe(true);
    expect(isBackupName("nutmeg-manual-20261229-151239.sql.gz")).toBe(true);
    for (const bad of [
      "../etc/passwd",
      "nutmeg-1.sql.gz",
      ".agent",
      "a/b.sql.gz",
      "nutmeg-20261229-151239.sql.gz.part",
    ]) {
      expect(isBackupName(bad)).toBe(false);
      expect(() => backupPath(bad)).toThrow();
    }
  });
});

describe("backup status", () => {
  it("reports no agent and no files for an empty folder", async () => {
    const s = await getBackupStatus();
    expect(s).toMatchObject({
      agentAvailable: false,
      pending: false,
      files: [],
      lastResult: null,
    });
  });

  it("lists files newest first, tells kinds apart and ignores other files", async () => {
    await writeFile(path.join(dir, "nutmeg-20261229-010000.sql.gz"), "aa");
    await writeFile(
      path.join(dir, "nutmeg-manual-20261229-020000.sql.gz"),
      "bbbb",
    );
    await writeFile(path.join(dir, "notes.txt"), "x");
    await utimes(
      path.join(dir, "nutmeg-20261229-010000.sql.gz"),
      new Date(1000),
      new Date(1000),
    );
    const s = await getBackupStatus();
    expect(s.files.map((f) => [f.name, f.kind, f.sizeBytes])).toEqual([
      ["nutmeg-manual-20261229-020000.sql.gz", "manual", 4],
      ["nutmeg-20261229-010000.sql.gz", "scheduled", 2],
    ]);
  });

  it("requires a live backup service, then queues once", async () => {
    await expect(requestBackup()).rejects.toThrow(/not running/);

    await writeFile(path.join(dir, ".agent"), "");
    await requestBackup();
    expect(existsSync(path.join(dir, ".request"))).toBe(true);
    expect((await getBackupStatus()).pending).toBe(true);
    await expect(requestBackup()).rejects.toThrow(/already queued/);

    await utimes(
      path.join(dir, ".agent"),
      new Date(Date.now() - 120_000),
      new Date(Date.now() - 120_000),
    );
    expect((await getBackupStatus()).agentAvailable).toBe(false);
  });

  it("reads the last result and deletes a backup", async () => {
    await writeFile(
      path.join(dir, ".last-result"),
      "error\t2026-12-29T09:00:00Z\tpg_dump failed\n",
    );
    const s = await getBackupStatus();
    expect(s.lastResult).toEqual({
      ok: false,
      at: "2026-12-29T09:00:00Z",
      detail: "pg_dump failed",
    });

    const name = "nutmeg-manual-20261229-020000.sql.gz";
    await writeFile(path.join(dir, name), "x");
    await deleteBackup(name);
    expect(existsSync(path.join(dir, name))).toBe(false);
    await deleteBackup(name); // idempotent
    await expect(deleteBackup("../x")).rejects.toThrow();
  });
});
