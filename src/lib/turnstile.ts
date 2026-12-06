import { captcha } from "better-auth/plugins";

/**
 * Cloudflare Turnstile bot check on email sign-in, sign-up and password reset.
 * Off unless TURNSTILE_SECRET_KEY is set, so local dev and tests need no keys.
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY must be set to match, or those requests are rejected.
 */
export function getTurnstilePlugins(env: NodeJS.ProcessEnv = process.env): ReturnType<typeof captcha>[] {
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secretKey) return [];
  return [captcha({ provider: "cloudflare-turnstile", secretKey })];
}
