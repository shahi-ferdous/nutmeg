import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { isNotNull, sql } from "drizzle-orm";
import { leastUsedColor } from "@/lib/avatar-colors";
import { db } from "./db";
import {
  account,
  session,
  twoFactor as twoFactorTable,
  user,
  verification,
} from "./db/schema";
import { sendEmail } from "./email";
import { env } from "./env";

type SocialProvider = { clientId: string; clientSecret: string };

const socialProviders: Record<string, SocialProvider> = {};
if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  socialProviders.google = {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
  };
}
if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
  socialProviders.github = {
    clientId: env.GITHUB_CLIENT_ID,
    clientSecret: env.GITHUB_CLIENT_SECRET,
  };
}

/** The palette colour fewest people have, so teammates look different. */
async function pickAvatarColor(): Promise<number> {
  try {
    const rows = await db
      .select({ color: user.avatarColor, total: sql<number>`count(*)` })
      .from(user)
      .where(isNotNull(user.avatarColor))
      .groupBy(user.avatarColor);
    return leastUsedColor(
      new Map(rows.map((row) => [Number(row.color), Number(row.total)])),
    );
  } catch {
    return 0;
  }
}

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export const auth = betterAuth({
  appName: "Nutmeg",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  // In development, trust whatever local port the app is being served on so
  // `next dev -p <port>` works without editing the environment.
  trustedOrigins: (request) => {
    const origins = [env.NEXT_PUBLIC_APP_URL];
    if (env.NODE_ENV !== "production") {
      const origin = request?.headers.get("origin");
      if (origin && LOCAL_ORIGIN.test(origin) && !origins.includes(origin)) {
        origins.push(origin);
      }
    }
    return origins;
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user,
      session,
      account,
      verification,
      twoFactor: twoFactorTable,
    },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    resetPasswordTokenExpiresIn: 60 * 30,
    async sendResetPassword({ user: targetUser, url }) {
      await sendEmail({
        to: targetUser.email,
        subject: "Reset your Nutmeg password",
        text: `Hi ${targetUser.name},\n\nReset your password by opening this link:\n${url}\n\nThis link expires in 30 minutes. If you did not request this, you can ignore this email.`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: false,
  },
  user: {
    additionalFields: {
      // Set by the hook below; never taken from a sign-up form.
      avatarColor: { type: "number", required: false, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        async before(newUser) {
          return { data: { ...newUser, avatarColor: await pickAvatarColor() } };
        },
      },
    },
  },
  socialProviders,
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-up/email": { window: 60, max: 5 },
      "/forget-password": { window: 300, max: 3 },
      "/reset-password": { window: 300, max: 5 },
    },
  },
  // TOTP for platform admins. Optional for ordinary users, but the admin panel
  // refuses to render until an admin has enrolled.
  plugins: [twoFactor({ issuer: "Nutmeg" }), nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
