import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db";
import { provisionUser } from "@/server/provision";
import { getTurnstilePlugins } from "@/lib/turnstile";

const secret = process.env.BETTER_AUTH_SECRET;
const baseURL = process.env.BETTER_AUTH_URL;

if (!secret || !baseURL) {
  throw new Error("BETTER_AUTH_SECRET and BETTER_AUTH_URL are required");
}

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

export const auth = betterAuth({
  secret,
  baseURL,
  trustedOrigins: [new URL(baseURL).origin],
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: false,
  },
  socialProviders: googleClientId && googleClientSecret ? {
    google: {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      scope: ["openid", "email", "profile"],
    },
  } : {},
  account: {
    accountLinking: {
      enabled: true,
      // Owner decision: Google verifies emails, so it may link to an existing email/password
      // account. requireLocalEmailVerified is off because there is no email provider yet, which
      // means someone who pre-registers another person's address with their own password keeps
      // access once the real owner signs in with Google. Turn requireLocalEmailVerified back on
      // when email verification is added (see the "Add an email provider" GitHub issue).
      trustedProviders: ["google"],
      requireLocalEmailVerified: false,
    },
  },
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          await provisionUser(user.id);
        },
      },
    },
  },
  plugins: [...getTurnstilePlugins(), nextCookies()], // nextCookies() stays last
});
