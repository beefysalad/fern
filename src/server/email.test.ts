import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailConfigProblem, emailEnabled, fromHeader, sendEmail } from "./email";
import { existingAccountEmail, resetPasswordEmail, verifyEmail } from "./email-templates";

const mail = { to: "a@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };
const configure = () => {
  vi.stubEnv("RESEND_API_KEY", "re_key");
  vi.stubEnv("EMAIL_FROM", "hello@fern.test");
};
beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("EMAIL_FROM", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("sendEmail", () => {
  it("needs both settings to count as set up", () => {
    expect(emailEnabled()).toBe(false);
    vi.stubEnv("RESEND_API_KEY", "x");
    expect(emailEnabled()).toBe(false);
    configure();
    expect(emailEnabled()).toBe(true);
  });
  it("posts to Resend with the key and a named sender", async () => {
    configure();
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "msg_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendEmail(mail);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_key");
    expect(JSON.parse(init.body)).toEqual({ from: "Fern <hello@fern.test>", to: ["a@example.com"], subject: "Hi", html: "<p>Hi</p>", text: "Hi" });
  });
  it("throws with Resend's reason, without the recipient or key", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: "validation_error", message: "The fern.test domain is not verified." }), { status: 403 })));
    const error = await sendEmail(mail).catch((e: Error) => e);
    expect((error as Error).message).toContain("not verified");
    expect((error as Error).message).not.toMatch(/a@example.com|re_key/);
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

describe("settings checks", () => {
  it("warns when only one setting is present, and when production has neither", () => {
    expect(emailConfigProblem({ RESEND_API_KEY: "k" } as unknown as NodeJS.ProcessEnv)).toMatch(/Only RESEND_API_KEY/);
    expect(emailConfigProblem({ EMAIL_FROM: "a@b.co" } as unknown as NodeJS.ProcessEnv)).toMatch(/Only EMAIL_FROM/);
    expect(emailConfigProblem({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toMatch(/cannot be sent/);
    expect(emailConfigProblem({ NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(emailConfigProblem({ RESEND_API_KEY: "k", EMAIL_FROM: "a@b.co", NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBeNull();
  });
  it("builds the sender from a bare address or one that already has a name", () => {
    expect(fromHeader("hello@fern.test")).toBe("Fern <hello@fern.test>");
    expect(fromHeader("Fern Team <hello@fern.test>")).toBe("Fern Team <hello@fern.test>");
  });
});

describe("templates", () => {
  it("tells an existing account owner to sign in, with no token in the link", () => {
    const m = existingAccountEmail("a@example.com", "https://fern.test/auth");
    expect(m.text).toContain("https://fern.test/auth");
    expect(m.text).not.toMatch(/token/);
  });
  it("put the link in both the html and text, escaped", () => {
    const url = "https://fern.test/api/auth/verify-email?token=a&x=1";
    for (const m of [verifyEmail("a@example.com", url), resetPasswordEmail("a@example.com", url)]) {
      expect(m.text).toContain(url);
      expect(m.html).toContain("token=a&amp;x=1");
      expect(m.html).not.toContain("token=a&x=1");
    }
  });
});
