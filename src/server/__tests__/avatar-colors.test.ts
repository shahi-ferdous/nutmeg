import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  AVATAR_COLOR_COUNT,
  avatarColorClass,
  hashColorIndex,
  leastUsedColor,
} from "@/lib/avatar-colors";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { user } from "@/server/db/schema";
import { listMembers } from "@/server/services/members";
import { addMember, createUser, seedWorkspace } from "@/test/factories";

describe("avatar colour helpers", () => {
  it("picks the least-used colour, lowest first on a tie", () => {
    expect(leastUsedColor(new Map())).toBe(0);
    expect(leastUsedColor(new Map([[0, 1]]))).toBe(1);
    const full = new Map<number, number>(
      Array.from({ length: AVATAR_COLOR_COUNT }, (_, i) => [i, 2]),
    );
    full.set(5, 1);
    expect(leastUsedColor(full)).toBe(5);
  });

  it("uses the stored colour, else a stable hash of the id", () => {
    expect(avatarColorClass("abc", 3)).toBe(avatarColorClass("zzz", 3));
    expect(avatarColorClass("abc", null)).toBe(avatarColorClass("abc"));
    expect(hashColorIndex("abc")).toBeGreaterThanOrEqual(0);
    expect(hashColorIndex("abc")).toBeLessThan(AVATAR_COLOR_COUNT);
    // Out-of-range stored values fall back rather than crash.
    expect(avatarColorClass("abc", 99)).toBe(avatarColorClass("abc"));
  });
});

describe("colours at sign-up", () => {
  it("gives each new account a colour nobody else is using yet", async () => {
    const colors: number[] = [];
    for (let i = 0; i < 3; i++) {
      const email = `c${i}-${crypto.randomUUID()}@example.test`;
      const res = await auth.api.signUpEmail({
        body: { name: `Colour ${i}`, email, password: "colourpass1" },
      });
      const [row] = await db
        .select({ color: user.avatarColor })
        .from(user)
        .where(eq(user.id, res.user.id));
      expect(row.color).not.toBeNull();
      colors.push(row.color!);
    }
    // Back-to-back sign-ups each take the then least-used colour.
    expect(new Set(colors).size).toBe(3);
  });

  it("can't be chosen through the sign-up form", async () => {
    const email = `x-${crypto.randomUUID()}@example.test`;
    await expect(
      auth.api.signUpEmail({
        body: {
          name: "Sneaky",
          email,
          password: "colourpass1",
          avatarColor: 15,
        } as never,
      }),
    ).rejects.toThrow(/not allowed/);
  });

  it("is returned with the member list", async () => {
    const owner = await createUser("Owner");
    const { ctx } = await seedWorkspace(owner, "Acme");
    await db.update(user).set({ avatarColor: 7 }).where(eq(user.id, owner.id));
    const other = await createUser("Other");
    await addMember(ctx.workspace, other, "member");
    const members = await listMembers(ctx);
    expect(members.find((m) => m.userId === owner.id)?.avatarColor).toBe(7);
    expect(members.find((m) => m.userId === other.id)?.avatarColor).toBeNull();
  });
});
