import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "@/server/crypto";
import {
  clearStorageConfig,
  getSavedStorageView,
  saveStorageConfig,
  storageConfigInput,
  testStorageConfig,
} from "@/server/admin/storage-config";
import { getStorageHealth } from "@/server/admin/service";
import {
  invalidateStorageConfig,
  resolveStorageConfig,
} from "@/server/storage/config";
import { createUser } from "@/test/factories";
import { grantPlatformAdmin } from "@/test/owner-db";
import { resetS3Mock, store } from "@/test/s3-mock";

vi.mock(
  "@aws-sdk/client-s3",
  async () => (await import("@/test/s3-mock")).s3Module,
);
vi.mock(
  "@aws-sdk/s3-request-presigner",
  async () => (await import("@/test/s3-mock")).presignerModule,
);

beforeEach(() => {
  resetS3Mock();
  invalidateStorageConfig();
});

const input = (over: Record<string, unknown> = {}) =>
  storageConfigInput.parse({
    provider: "minio",
    endpoint: "http://minio.local:9000/",
    region: "us-east-1",
    bucket: "my-bucket",
    accessKeyId: "AKIA-ADMIN",
    secretAccessKey: "admin-secret-value",
    forcePathStyle: true,
    ...over,
  });

describe("secret encryption", () => {
  it("round-trips and never stores plaintext", () => {
    const enc = encryptSecret("hunter2-secret");
    expect(enc).not.toContain("hunter2");
    expect(decryptSecret(enc)).toBe("hunter2-secret");
    // random IV: same input, different ciphertext
    expect(encryptSecret("hunter2-secret")).not.toBe(enc);
  });

  it("rejects tampered ciphertext", () => {
    const parts = encryptSecret("abc").split(".");
    parts[3] = Buffer.from("xxxxxxxx").toString("base64url");
    expect(() => decryptSecret(parts.join("."))).toThrow();
  });
});

describe("storage configuration", () => {
  it("falls back to the environment, then prefers a saved config", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);

    expect((await resolveStorageConfig())?.source).toBe("env");

    const result = await saveStorageConfig(admin.id, input());
    expect(result.ok).toBe(true);

    const active = await resolveStorageConfig();
    expect(active).toMatchObject({
      source: "admin",
      bucket: "my-bucket",
      endpoint: "http://minio.local:9000",
      accessKeyId: "AKIA-ADMIN",
      secretAccessKey: "admin-secret-value",
      forcePathStyle: true,
    });

    await clearStorageConfig(admin.id);
    expect((await resolveStorageConfig())?.source).toBe("env");
  });

  it("never exposes the secret to the panel", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    await saveStorageConfig(admin.id, input());

    const view = await getSavedStorageView(admin.id);
    const health = await getStorageHealth(admin.id);
    const serialised = JSON.stringify([view, health]);
    expect(serialised).not.toContain("admin-secret-value");
    expect(serialised.toLowerCase()).not.toContain("secretaccesskey");
    expect(view?.hasSecret).toBe(true);
    expect(health.source).toBe("admin");
  });

  it("keeps the saved secret when the field is left blank", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    await saveStorageConfig(admin.id, input());
    await saveStorageConfig(
      admin.id,
      input({ secretAccessKey: "", bucket: "other-bucket" }),
    );
    const active = await resolveStorageConfig();
    expect(active?.bucket).toBe("other-bucket");
    expect(active?.secretAccessKey).toBe("admin-secret-value");
  });

  it("requires a secret on first save", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    await expect(
      saveStorageConfig(admin.id, input({ secretAccessKey: "" })),
    ).rejects.toThrow(/secret/i);
  });

  it("probes with a throwaway object and cleans up", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    const result = await testStorageConfig(admin.id, input());
    expect(result.ok).toBe(true);
    expect(result.steps.map((s) => s.step)).toEqual([
      "write",
      "stat",
      "read",
      "delete",
    ]);
    expect(store.size).toBe(0);
  });

  it("does not save a configuration that fails the probe", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    const s3 = await import("@/test/s3-mock");
    const spy = vi
      .spyOn(s3.S3Client.prototype, "send")
      .mockRejectedValueOnce(
        Object.assign(new Error("denied SECRET-LEAK"), {
          name: "AccessDenied",
          $metadata: { httpStatusCode: 403 },
        }),
      );
    const result = await saveStorageConfig(admin.id, input());
    spy.mockRestore();

    expect(result.ok).toBe(false);
    expect(result.steps[0].detail).toMatch(/access denied/i);
    expect(JSON.stringify(result)).not.toContain("SECRET-LEAK");
    expect(await getSavedStorageView(admin.id)).toBeNull();
  });

  it("reports a saved secret that can no longer be decrypted", async () => {
    const admin = await createUser("Op");
    await grantPlatformAdmin(admin.id);
    await saveStorageConfig(admin.id, input());
    const { withPlatformAdmin } = await import("@/server/db/tenant");
    const { platformSetting } = await import("@/server/db/schema");
    await withPlatformAdmin(admin.id, (tx) =>
      tx.update(platformSetting).set({
        value: {
          provider: "minio",
          endpoint: "http://x",
          region: "r",
          bucket: "b",
          accessKeyId: "a",
          secretAccessKeyEnc: "v1.AAAA.AAAA.AAAA",
          forcePathStyle: true,
        },
      }),
    );
    invalidateStorageConfig();
    expect(await resolveStorageConfig()).toBeNull();
    expect((await getStorageHealth(admin.id)).problem).toMatch(/decrypt/i);
  });

  it("only platform admins can write settings", async () => {
    const user = await createUser("Not admin");
    const { db } = await import("@/server/db");
    const { platformSetting } = await import("@/server/db/schema");
    await expect(
      db.insert(platformSetting).values({ key: "storage", value: {} }),
    ).rejects.toThrow();
  });
});
