import { after } from "next/server";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { createAuthMiddleware } from "better-auth/api";
import { oauthProvider } from "@better-auth/oauth-provider";
import { db } from "@/lib/db";
import { provisionUser } from "@/server/provision";
import { getTurnstilePlugins } from "@/lib/turnstile";
import { emailConfigProblem, emailEnabled, sendEmail } from "@/server/email";
import { existingAccountEmail, resetPasswordEmail, verifyEmail } from "@/server/email-templates";
import { mcpResource, OAUTH_SCOPES } from "@/server/mcp-oauth";
import { guardClientRegistration } from "@/server/oauth-registration";
import { forceConsentPrompt } from "@/server/oauth-consent";
import { desktopExchange } from "@/lib/desktop-auth-plugin";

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
  hooks: {
    // Narrows open client registration to MCP callbacks and caps it per address (the plugin allows any https callback),
    // and makes every authorization request show Fern's consent page, even for an app the user approved before.
    before: createAuthMiddleware(async (ctx) => {
      await guardClientRegistration(ctx);
      forceConsentPrompt(ctx);
    }),
  },
  plugins: [
    ...getTurnstilePlugins(),
    // OAuth sign-in for MCP clients such as Claude Code: they register themselves, a signed-in user approves them on
    // Fern's consent page, and they get an access token for /api/mcp only.
    oauthProvider({
      // Signed out, the provider sends people to the consent page too: the proxy turns that into /auth?next=<the page>,
      // so signing in (password, Google or an emailed link) returns to the same request. /auth itself would drop it.
      loginPage: "/oauth/consent",
      consentPage: "/oauth/consent",
      scopes: OAUTH_SCOPES,
      // Opaque access tokens, stored hashed and looked up on every call, so revoking takes effect at once. No JWT plugin.
      disableJwtPlugin: true,
      // Clients register without an account; the guard in hooks.before narrows what they may register.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // Claude Code registers a http://127.0.0.1 callback and may omit application_type; such clients count as native.
      clientRegistrationDefaultApplicationType: "infer",
      // No client_credentials: every token belongs to a user who approved it.
      grantTypes: ["authorization_code", "refresh_token"],
      accessTokenExpiresIn: 60 * 60,
      refreshTokenExpiresIn: 30 * 24 * 60 * 60,
      // allowedScopes is set so the seeded row has no null list (Prisma refuses null for String[]).
      resources: [{ identifier: mcpResource(), name: "Fern MCP", allowedScopes: OAUTH_SCOPES }],
      clientRegistrationDefaultResources: [mcpResource()],
    }),
    // The Fern desktop app trades a one-time code for its own session (see the desktop app design spec).
    desktopExchange(),
    nextCookies(), // stays last
  ],
});
