import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { signToken, verifyToken } from "@/server/crypto";
import {
  saveStorageConfig,
  storageConfigInput,
  testStorageConfig,
} from "@/server/admin/storage-config";
import { getStorageHealth } from "@/server/admin/service";
import {
  invalidateStorageConfig,
  resolveStorageConfig,
} from "@/server/storage/config";
import {
  deleteLocal,
  listLocal,
  readHeadLocal,
  resolveKeyPath,
  statLocal,
  writeLocal,
  writeLocalStream,
} from "@/server/storage/local";
import { createUser } from "@/test/factories";
import { grantPlatformAdmin } from "@/test/owner-db";
import { env } from "@/server/env";

let dir: string;
const config = () => ({
  kind: "local" as const,
  source: "admin" as const,
  dir,
});

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "nutmeg-local-"));
  (env as { LOCAL_STORAGE_DIR: string }).LOCAL_STORAGE_DIR = dir;
  invalidateStorageConfig();
});
afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const bytes = (s: string) => new TextEncoder().encode(s);

describe("local driver", () => {
  it("writes, stats, reads, lists and deletes", async () => {
    const key = "workspaces/w1/files/a.png";
    await writeLocal(config(), key, bytes("hello world"));
    expect((await statLocal(config(), key))?.size).toBe(11);
    expect(
      new TextDecoder().decode((await readHeadLocal(config(), key, 5))!),
    ).toBe("hello");
    expect(await listLocal(config(), "workspaces/w1/")).toEqual([
      { key, size: 11 },
    ]);
    await deleteLocal(config(), key);
    expect(await statLocal(config(), key)).toBeNull();
    await deleteLocal(config(), key); // idempotent
    expect(await readHeadLocal(config(), key, 4)).toBeNull();
  });

  it("refuses keys that escape the folder", () => {
    expect(() => resolveKeyPath(dir, "../outside.txt")).toThrow();
    expect(() => resolveKeyPath(dir, "workspaces/../../x")).toThrow();
    expect(() => resolveKeyPath(dir, "/etc/passwd")).toThrow();
    expect(resolveKeyPath(dir, "workspaces/w/files/ok.png")).toContain(dir);
  });

  it("streams with an exact length and leaves no partial file", async () => {
    const key = "workspaces/w1/files/s.bin";
    await writeLocalStream(
      config(),
      key,
      Readable.from([Buffer.from("12345")]),
      5,
    );
    expect((await statLocal(config(), key))?.size).toBe(5);

    await expect(
      writeLocalStream(
        config(),
        "workspaces/w1/files/big.bin",
        Readable.from([Buffer.from("123456")]),
        5,
      ),
    ).rejects.toThrow();
    await expect(
      writeLocalStream(
        config(),
        "workspaces/w1/files/short.bin",
        Readable.from([Buffer.from("12")]),
        5,
      ),
    ).rejects.toThrow();
    const left = await listLocal(config(), "workspaces/w1/");
    expect(left.map((f) => f.key)).toEqual([key]);
  });
});

describe("signed tokens", () => {
  it("verifies, and rejects tampering and expiry", () => {
    const t = signToken({ op: "get", key: "k", exp: Date.now() + 60_000 });
    expect(verifyToken<{ key: string; exp: number }>(t)?.key).toBe("k");
    const [body, mac] = t.split(".");
    const forged = Buffer.from(
      JSON.stringify({ op: "get", key: "other", exp: Date.now() + 60_000 }),
    ).toString("base64url");
    expect(verifyToken(`${forged}.${mac}`)).toBeNull();
    expect(verifyToken(`${body}.x`)).toBeNull();
    expect(verifyToken(signToken({ exp: Date.now() - 1 }))).toBeNull();
  });
});

describe("admin: this server's disk", () => {
  it("probes, saves and takes precedence over env", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);

    const input = storageConfigInput.parse({ provider: "local" });
    const probe = await testStorageConfig(admin.id, input);
    expect(probe.ok).toBe(true);
    expect(probe.steps.map((s) => s.step)).toEqual([
      "folder",
      "write",
      "stat",
      "read",
      "delete",
    ]);

    expect((await resolveStorageConfig())?.kind).toBe("s3"); // env bucket in tests
    expect((await saveStorageConfig(admin.id, input)).ok).toBe(true);
    const active = await resolveStorageConfig();
    expect(active).toMatchObject({ kind: "local", source: "admin", dir });

    const health = await getStorageHealth(admin.id);
    expect(health).toMatchObject({
      kind: "local",
      localDir: dir,
      configured: true,
    });
    expect(health.freeBytes).toBeGreaterThan(0);
  });

  it("reports an unwritable folder without leaking the path", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    (env as { LOCAL_STORAGE_DIR: string }).LOCAL_STORAGE_DIR =
      "/proc/nutmeg-cannot-write-here";
    invalidateStorageConfig();
    const probe = await testStorageConfig(
      admin.id,
      storageConfigInput.parse({ provider: "local" }),
    );
    expect(probe.ok).toBe(false);
    expect(JSON.stringify(probe)).not.toContain("/proc");
  });
});

describe("local file route", () => {
  async function useLocal() {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    await saveStorageConfig(
      admin.id,
      storageConfigInput.parse({ provider: "local" }),
    );
  }
  const params = (token: string) =>
    ({ params: Promise.resolve({ token }) }) as never;
  const tokenOf = (url: string) => url.split("/").pop()!;

  it("uploads with a signed URL, enforcing type and length, then serves it back", async () => {
    await useLocal();
    const { generateDownloadUrl, generateUploadUrl } =
      await import("@/server/storage/r2");
    const { PUT, GET } = await import("@/app/api/storage/local/[token]/route");
    const key = "workspaces/w1/files/pic.png";
    const body = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);

    const url = await generateUploadUrl(key, "image/png", body.length);
    expect(url.startsWith("/api/storage/local/")).toBe(true);
    const put = (b: Uint8Array, type = "image/png") =>
      PUT(
        new Request("http://x" + url, {
          method: "PUT",
          body: b,
          headers: { "content-type": type },
          duplex: "half",
        } as RequestInit),
        params(tokenOf(url)),
      );

    expect((await put(body, "text/html")).status).toBe(400);
    expect((await put(new Uint8Array([1, 2, 3]))).status).toBe(400);
    expect((await put(body)).status).toBe(200);
    expect((await statLocal(config(), key))?.size).toBe(8);

    const get = await generateDownloadUrl(key, {
      contentType: "image/png",
      filename: "a b.png",
    });
    const res = await GET(new Request("http://x" + get), params(tokenOf(get)));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(body);

    // An upload token cannot read, a download token cannot write, junk is 404.
    expect(
      (await GET(new Request("http://x"), params(tokenOf(url)))).status,
    ).toBe(404);
    expect(
      (
        await PUT(
          new Request("http://x", {
            method: "PUT",
            body,
            headers: { "content-type": "image/png" },
          }),
          params(tokenOf(get)),
        )
      ).status,
    ).toBe(404);
    expect(
      (await GET(new Request("http://x"), params("junk.token"))).status,
    ).toBe(404);
  });
});
