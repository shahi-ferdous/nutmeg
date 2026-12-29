import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-next";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { account, user } from "@/server/db/schema";
import {
  createMemberAccount,
  generatePassword,
} from "@/server/services/member-accounts";
import {
  canCreateWorkspace,
  canCreateWorkspaceFrom,
  listWorkspacesForUser,
} from "@/server/services/workspaces";
import { createInvitation, redeemInvitation } from "@/server/services/invites";
import { addMember, createUser, seedWorkspace } from "@/test/factories";

describe("safeNext", () => {
  it("keeps in-app paths and rejects anything else", () => {
    expect(safeNext("/invite/abc123")).toBe("/invite/abc123");
    expect(safeNext("/w/acme?x=1")).toBe("/w/acme?x=1");
    expect(safeNext(null)).toBe("/");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/");
    expect(safeNext("javascript:alert(1)")).toBe("/");
  });
});

describe("who can create a workspace", () => {
  it("allows new users and admins, not people who are only members", () => {
    expect(canCreateWorkspaceFrom([])).toBe(true);
    expect(canCreateWorkspaceFrom([{ role: "member" }])).toBe(false);
    expect(
      canCreateWorkspaceFrom([{ role: "member" }, { role: "admin" }]),
    ).toBe(true);
  });

  it("an invited member joins first and then cannot create one", async () => {
    const owner = await createUser("Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    const joiner = await createUser("Joiner");

    expect(await canCreateWorkspace(joiner.id)).toBe(true); // before joining

    const invite = await createInvitation(ctx, {
      role: "member",
      expiresInDays: 7,
      maxUses: 1,
    });
    const result = await redeemInvitation(joiner.id, invite.token);
    expect(result.status).toBe("joined");

    expect(await canCreateWorkspace(joiner.id)).toBe(false);
    expect((await listWorkspacesForUser(joiner.id)).length).toBe(1);
  });

  it("an invited admin may create their own afterwards", async () => {
    const owner = await createUser("Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    const joiner = await createUser("Joiner");
    await addMember(ctx.workspace, joiner, "admin");
    expect(await canCreateWorkspace(joiner.id)).toBe(true);
  });
});

describe("createMemberAccount", () => {
  it("creates an account that can sign in, and adds it to the workspace", async () => {
    const owner = await createUser("Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    const email = `new-${crypto.randomUUID()}@example.test`;

    const result = await createMemberAccount(ctx, {
      name: "New Person",
      email: email.toUpperCase(),
      role: "member",
    });
    expect(result.status).toBe("created");
    if (result.status !== "created") return;

    expect(result.password.length).toBeGreaterThanOrEqual(16);
    const members = await listWorkspacesForUser(result.userId);
    expect(members.map((w) => w.slug)).toEqual([ctx.workspace.slug]);
    expect(members[0].role).toBe("member");

    const signedIn = await auth.api.signInEmail({
      body: { email, password: result.password },
    });
    expect(signedIn.user.id).toBe(result.userId);
  });

  it("refuses an email that already has an account and leaves it untouched", async () => {
    const owner = await createUser("Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    const existing = await createUser("Existing");
    const before = await db
      .select()
      .from(account)
      .where(eq(account.userId, existing.id));

    const result = await createMemberAccount(ctx, {
      name: "Someone",
      email: existing.email,
      role: "admin",
    });
    expect(result.status).toBe("email_taken");

    const after = await db
      .select()
      .from(account)
      .where(eq(account.userId, existing.id));
    expect(after).toEqual(before);
    expect(await listWorkspacesForUser(existing.id)).toEqual([]);
  });

  it("does not leave an account behind outside the workspace's reach", async () => {
    const owner = await createUser("Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    const email = `x-${crypto.randomUUID()}@example.test`;
    const result = await createMemberAccount(ctx, {
      name: "X",
      email,
      role: "member",
    });
    expect(result.status).toBe("created");
    const rows = await db.select().from(user).where(eq(user.email, email));
    expect(rows.length).toBe(1);
  });

  it("generates distinct passwords from a readable alphabet", () => {
    const a = generatePassword();
    const b = generatePassword();
    expect(a).not.toBe(b);
    expect(a).toMatch(
      /^[abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789]{16}$/,
    );
  });
});
