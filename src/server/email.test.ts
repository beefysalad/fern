import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailEnabled, sendEmail } from "./email";
import { resetPasswordEmail, verifyEmail } from "./email-templates";

const mail = { to: "a@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };
const configure = () => {
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct123");
  vi.stubEnv("CLOUDFLARE_EMAIL_API_TOKEN", "tok");
  vi.stubEnv("EMAIL_FROM", "hello@fern.test");
};
beforeEach(() => {
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", ""); vi.stubEnv("CLOUDFLARE_EMAIL_API_TOKEN", ""); vi.stubEnv("EMAIL_FROM", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("sendEmail", () => {
  it("needs all three settings to count as set up", () => {
    expect(emailEnabled()).toBe(false);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "x");
    expect(emailEnabled()).toBe(false);
    configure();
    expect(emailEnabled()).toBe(true);
  });
  it("posts to the Cloudflare send endpoint with the token", async () => {
    configure();
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, errors: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendEmail(mail);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acct123/email/sending/send");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body)).toEqual({ to: "a@example.com", from: { address: "hello@fern.test", name: "Fern" }, subject: "Hi", html: "<p>Hi</p>", text: "Hi" });
  });
  it("throws with Cloudflare's reason, without the recipient or token", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, errors: [{ code: 1, message: "email.sending.error.recipient_plan_restricted" }] }), { status: 403 })));
    const error = await sendEmail(mail).catch((e: Error) => e);
    expect((error as Error).message).toContain("recipient_plan_restricted");
    expect((error as Error).message).not.toMatch(/a@example.com|tok/);
  });
  it("logs instead of sending in development, and refuses in production", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("NODE_ENV", "development");
    await sendEmail(mail);
    expect(info).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("NODE_ENV", "production");
    await expect(sendEmail(mail)).rejects.toThrow(/not configured/);
  });
});

describe("templates", () => {
  it("put the link in both the html and text, escaped", () => {
    const url = "https://fern.test/api/auth/verify-email?token=a&x=1";
    for (const m of [verifyEmail("a@example.com", url), resetPasswordEmail("a@example.com", url)]) {
      expect(m.text).toContain(url);
      expect(m.html).toContain("token=a&amp;x=1");
      expect(m.html).not.toContain("token=a&x=1");
    }
  });
});
