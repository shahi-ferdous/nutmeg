import { describe, expect, it } from "vitest";
import {
  createInvitation,
  listInvitations,
  previewInvitation,
  redeemInvitation,
  revokeInvitation,
} from "@/server/services/invites";
import { createUser, addMember, seedWorkspace } from "@/test/factories";
import { MAX_MEMBERS_PER_WORKSPACE } from "@/server/storage/limits";

async function setup() {
  const owner = await createUser("Owner");
  const seeded = await seedWorkspace(owner, "Acme");
  return { owner, ...seeded };
}

describe("invitations", () => {
  it("redeems a valid invite and adds the member", async () => {
    const { ctx } = await setup();
    const joiner = await createUser("Joiner");

    const created = await createInvitation(ctx, {
      role: "member",
      expiresInDays: 7,
      maxUses: 1,
    });

    const preview = await previewInvitation(joiner.id, created.token);
    expect(preview.status).toBe("valid");
    if (preview.status === "valid") {
      expect(preview.workspaceName).toBe("Acme");
      expect(preview.alreadyMember).toBe(false);
    }

    const result = await redeemInvitation(joiner.id, created.token);
    expect(result.status).toBe("joined");

    const again = await previewInvitation(joiner.id, created.token);
    if (again.status === "valid") {
      expect(again.alreadyMember).toBe(true);
    }
  });

  it("rejects an expired invite", async () => {
    const { ctx } = await setup();
    const joiner = await createUser("Joiner");

    const created = await createInvitation(ctx, {
      role: "member",
      expiresInDays: -1,
      maxUses: 1,
    });

    expect((await previewInvitation(joiner.id, created.token)).status).toBe(
      "invalid",
    );
    expect((await redeemInvitation(joiner.id, created.token)).status).toBe(
      "invalid",
    );
  });

  it("rejects a revoked invite", async () => {
    const { ctx } = await setup();
    const joiner = await createUser("Joiner");

    const created = await createInvitation(ctx, {
      role: "member",
      expiresInDays: 7,
      maxUses: 5,
    });
    await revokeInvitation(ctx, created.invitation.id);

    expect((await redeemInvitation(joiner.id, created.token)).status).toBe(
      "invalid",
    );
  });

  it("enforces max uses", async () => {
    const { ctx } = await setup();
    const first = await createUser("First");
    const second = await createUser("Second");

    const created = await createInvitation(ctx, {
      role: "member",
      expiresInDays: 7,
      maxUses: 1,
    });

    expect((await redeemInvitation(first.id, created.token)).status).toBe(
      "joined",
    );
    expect((await redeemInvitation(second.id, created.token)).status).toBe(
      "invalid",
    );
  });

  it("rejects a garbage token", async () => {
    const { ctx } = await setup();
    const joiner = await createUser("Joiner");
    expect(
      (await redeemInvitation(joiner.id, "not-a-real-token-value")).status,
    ).toBe("invalid");
    expect(ctx.workspace.id).toBeTruthy();
  });

  it("lists invitations for the workspace", async () => {
    const { ctx } = await setup();
    await createInvitation(ctx, {
      role: "admin",
      expiresInDays: 3,
      maxUses: 2,
    });
    const list = await listInvitations(ctx);
    expect(list).toHaveLength(1);
    expect(list[0].role).toBe("admin");
  });

  it("refuses a redemption that would exceed the configured member limit", async () => {
    const { ctx, workspace } = await setup();

    // The owner already occupies one seat.
    for (let index = 0; index < MAX_MEMBERS_PER_WORKSPACE - 1; index++) {
      const member = await createUser(`Member ${index}`);
      await addMember(workspace, member, "member");
    }

    const invite = await createInvitation(ctx, {
      role: "member",
      expiresInDays: 7,
      maxUses: 5,
    });

    const late = await createUser("Late Joiner");
    const result = await redeemInvitation(late.id, invite.token);

    expect(result.status).toBe("workspace_full");
  });
});
