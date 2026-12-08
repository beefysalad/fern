import { after } from "next/server";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db";
import { provisionUser } from "@/server/provision";
import { getTurnstilePlugins } from "@/lib/turnstile";
import { emailConfigProblem, emailEnabled, sendEmail } from "@/server/email";
import { existingAccountEmail, resetPasswordEmail, verifyEmail } from "@/server/email-templates";

const secret = process.env.BETTER_AUTH_SECRET;
const baseURL = process.env.BETTER_AUTH_URL;

if (!secret || !baseURL) {
  throw new Error("BETTER_AUTH_SECRET and BETTER_AUTH_URL are required");
}

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

// Verification is only required once email can actually be sent, so local development works without any setup.
const verifyEmails = emailEnabled();
const emailProblem = emailConfigProblem();
if (emailProblem) console.error(`[email] ${emailProblem}`);

// Sends after the response, so a slow mail API neither delays sign-in nor shows whether an address has an account.
function afterResponse(task: () => Promise<void>) {
  const run = () => task().catch((error) => console.error("Email failed:", error instanceof Error ? error.message : error));
  try { after(run); } catch { void run(); }
}

export const auth = betterAuth({
  secret,
  baseURL,
  trustedOrigins: [new URL(baseURL).origin],
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: verifyEmails,
    resetPasswordTokenExpiresIn: 60 * 60,
    // A reset is often because someone else got in, so it must end every other session too.
    revokeSessionsOnPasswordReset: true,
    // Signing up with an address that already has an account would otherwise show "check your email" and send nothing.
    onExistingUserSignUp: async ({ user }) => afterResponse(() => sendEmail(existingAccountEmail(user.email, `${new URL(baseURL).origin}/auth`))),
    sendResetPassword: async ({ user, url }) => afterResponse(() => sendEmail(resetPasswordEmail(user.email, url))),
  },
  emailVerification: {
    sendOnSignUp: verifyEmails,
    sendOnSignIn: verifyEmails,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => afterResponse(() => sendEmail(verifyEmail(user.email, url))),
  },
  socialProviders: googleClientId && googleClientSecret ? {
    google: {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      scope: ["openid", "email", "profile"],
    },
  } : {},
  account: {
    // Google access and refresh tokens are stored encrypted with BETTER_AUTH_SECRET, so a leaked database or backup
    // does not hand out calendar access. Rows saved before this are still read as they are and re-encrypted when
    // Google next refreshes them.
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
      // Google verifies emails, so it may link to an existing email/password account, but only one whose address
      // was verified too. Always, even with email off: otherwise anyone could pre-register another person's address
      // with their own password and keep access once the real owner signs in with Google.
      trustedProviders: ["google"],
      requireLocalEmailVerified: true,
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
