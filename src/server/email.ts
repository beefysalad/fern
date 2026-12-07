const API = "https://api.cloudflare.com/client/v4";

export type Email = { to: string; subject: string; html: string; text: string };

/** Cloudflare Email Service settings, or null when email is not set up (local development). */
export function emailConfig() {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_EMAIL_API_TOKEN?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  return account && token && from ? { account, token, from } : null;
}
export const emailEnabled = () => emailConfig() !== null;

/**
 * Sends one email through Cloudflare Email Service. With no settings it prints the message to the server log in
 * development, so links can be followed by hand, and refuses in production rather than silently dropping mail.
 */
export async function sendEmail(mail: Email): Promise<void> {
  const config = emailConfig();
  if (!config) {
    if (process.env.NODE_ENV === "production") throw new Error("Email is not configured");
    console.info(`[email, not sent: no Cloudflare settings] to ${mail.to}: ${mail.subject}\n${mail.text}`);
    return;
  }
  const res = await fetch(`${API}/accounts/${encodeURIComponent(config.account)}/email/sending/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ to: mail.to, from: { address: config.from, name: "Fern" }, subject: mail.subject, html: mail.html, text: mail.text }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as { success?: boolean; errors?: { code?: number; message?: string }[] } | null;
  if (!res.ok || body?.success === false) {
    const why = body?.errors?.map((e) => e.message ?? e.code).join(", ") || res.statusText;
    throw new Error(`Email send failed (${res.status}): ${why}`);
  }
}
