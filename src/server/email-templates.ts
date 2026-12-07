import type { Email } from "./email";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function layout(opts: { heading: string; body: string; button: string; url: string; note: string }): { html: string; text: string } {
  const url = esc(opts.url);
  const html = `<!doctype html><html><body style="margin:0;background:#f6f4f9;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#2f2e2a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border:1px solid #e8e4ee;border-radius:14px" cellpadding="0" cellspacing="0"><tr><td style="padding:32px">
<div style="font-size:20px;font-weight:600;color:#7a2fc2;letter-spacing:-.02em">Fern</div>
<h1 style="font-size:22px;margin:20px 0 8px;letter-spacing:-.02em">${esc(opts.heading)}</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 24px;color:#4b4a46">${esc(opts.body)}</p>
<a href="${url}" style="display:inline-block;background:#7a2fc2;color:#ffffff;text-decoration:none;font-weight:500;font-size:15px;padding:12px 22px;border-radius:10px">${esc(opts.button)}</a>
<p style="font-size:13px;line-height:1.6;color:#6f6e69;margin:24px 0 0">Or paste this link into your browser:<br><span style="word-break:break-all">${url}</span></p>
<p style="font-size:13px;line-height:1.6;color:#6f6e69;margin:16px 0 0">${esc(opts.note)}</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `${opts.heading}\n\n${opts.body}\n\n${opts.url}\n\n${opts.note}`;
  return { html, text };
}

export function verifyEmail(to: string, url: string): Email {
  return {
    to, subject: "Confirm your email for Fern",
    ...layout({ heading: "Confirm your email", body: "Thanks for joining Fern. Confirm this address to finish setting up your account.", button: "Confirm email", url, note: "If you did not create a Fern account, you can ignore this email." }),
  };
}

export function resetPasswordEmail(to: string, url: string): Email {
  return {
    to, subject: "Reset your Fern password",
    ...layout({ heading: "Reset your password", body: "Someone asked to reset the password for this Fern account. This link works for one hour.", button: "Choose a new password", url, note: "If that was not you, ignore this email. Your password stays the same." }),
  };
}
