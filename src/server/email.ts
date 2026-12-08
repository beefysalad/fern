import "server-only";
const API = "https://api.resend.com/emails";

export type Email = { to: string; subject: string; html: string; text: string };

/** Resend settings, or null when email is not set up (local development). */
export function emailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  return apiKey && from ? { apiKey, from } : null;
}
export const emailEnabled = () => emailConfig() !== null;

/** What is wrong with the email settings, if anything. Exactly one of the two set is almost always a mistake. */
export function emailConfigProblem(env: NodeJS.ProcessEnv = process.env): string | null {
  const key = Boolean(env.RESEND_API_KEY?.trim()), from = Boolean(env.EMAIL_FROM?.trim());
  if (key !== from) return `Only ${key ? "RESEND_API_KEY" : "EMAIL_FROM"} is set. Set both or neither, otherwise email stays off.`;
  if (!key && env.NODE_ENV === "production") return "RESEND_API_KEY and EMAIL_FROM are not set, so password reset emails cannot be sent.";
  return null;
}

/** The From header. EMAIL_FROM may be a bare address or already carry a display name. */
export const fromHeader = (from: string) => (/<[^<>]+>\s*$/.test(from) ? from : `Fern <${from}>`);

/**
 * Sends one email through Resend. With no settings it prints the message to the server log in development, so links
 * can be followed by hand, and refuses in production rather than silently dropping mail.
 */
export async function sendEmail(mail: Email): Promise<void> {
  const config = emailConfig();
  if (!config) {
    if (process.env.NODE_ENV === "production") throw new Error("Email is not configured");
    console.info(`[email, not sent: no Resend settings] to ${mail.to}: ${mail.subject}\n${mail.text}`);
    return;
  }
  const res = await fetch(API, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: fromHeader(config.from), to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as { id?: string; name?: string; message?: string } | null;
  if (!res.ok || !body?.id) {
    throw new Error(`Email send failed (${res.status}): ${body?.name ?? ""} ${body?.message ?? res.statusText}`.trim());
  }
}
