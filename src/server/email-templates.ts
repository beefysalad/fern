import "server-only";
import type { Email } from "./email";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Mail clients block SVG and relative paths, so the logo is a PNG on the public site.
const LOGO = "https://fernlife.site/brand/fern-logo-light.png";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

function layout(opts: { preview: string; heading: string; body: string; button: string; url: string; note: string }): { html: string; text: string } {
  const url = esc(opts.url);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:#f3eefa;font-family:${FONT};color:#2f2e2a;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(opts.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3eefa"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 20px" align="left"><img src="${LOGO}" width="116" height="32" alt="Fern" style="display:block;border:0;height:32px;width:116px"></td></tr>
<tr><td style="background:#ffffff;border:1px solid #e6dff0;border-radius:18px;padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="height:5px;background:#7a2fc2;border-radius:18px 18px 0 0;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:36px 36px 32px">
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.25;font-weight:650;letter-spacing:-.02em;color:#23222a">${esc(opts.heading)}</h1>
<p style="margin:0 0 28px;font-size:16px;line-height:1.65;color:#4b4a52">${esc(opts.body)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:12px;background:#7a2fc2"><a href="${url}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px">${esc(opts.button)}</a></td></tr></table>
<p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #eee9f4;font-size:13px;line-height:1.6;color:#77757f">Button not working? Paste this link into your browser:<br><a href="${url}" style="color:#7a2fc2;word-break:break-all;text-decoration:underline">${url}</a></p>
</td></tr></table>
</td></tr>
<tr><td style="padding:20px 8px 0;font-size:13px;line-height:1.6;color:#77757f" align="left">${esc(opts.note)}<br><br><span style="color:#9a98a2">Fern &middot; fernlife.site</span></td></tr>
</table></td></tr></table></body></html>`;
  const text = `${opts.heading}\n\n${opts.body}\n\n${opts.button}: ${opts.url}\n\n${opts.note}\n\nFern - fernlife.site`;
  return { html, text };
}

export function verifyEmail(to: string, url: string): Email {
  return {
    to, subject: "Confirm your email for Fern",
    ...layout({ preview: "One click and your Fern account is ready.", heading: "Confirm your email", body: "Thanks for joining Fern. Confirm this address to finish setting up your account.", button: "Confirm email", url, note: "Only confirm if you created this account yourself. If you did not, ignore this email." }),
  };
}

export function existingAccountEmail(to: string, url: string): Email {
  return {
    to, subject: "You already have a Fern account",
    ...layout({ preview: "That address already has a Fern account.", heading: "You already have an account", body: "Someone tried to create a Fern account with this address, but one already exists. Sign in, or reset your password if you have forgotten it.", button: "Go to sign in", url, note: "If that was not you, ignore this email. Nothing about your account has changed." }),
  };
}

export function resetPasswordEmail(to: string, url: string): Email {
  return {
    to, subject: "Reset your Fern password",
    ...layout({ preview: "Choose a new password. The link works for one hour.", heading: "Reset your password", body: "Someone asked to reset the password for this Fern account. This link works for one hour.", button: "Choose a new password", url, note: "If that was not you, ignore this email. Your password stays the same." }),
  };
}
