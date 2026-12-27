// Branded HTML for outgoing email. Tables and inline styles on purpose: many email apps ignore anything newer.
const SITE = "https://www.zypdrive.com";
const GREEN = "#17795f";
const INK = "#0b1220";
const MUTED = "#4f5b6d";
const FONT = "font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

export function escapeHtml(value: string): string {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (c) => map[c]);
}

const link = (href: string, label: string) =>
  `<a href="${href}" style="color:${GREEN};text-decoration:underline;">${label}</a>`;

const paragraph = (html: string) =>
  `<p style="margin:0 0 16px;${FONT}font-size:16px;line-height:24px;color:${INK};">${html}</p>`;

/** `body` must already be safe HTML. `preview` is the line inboxes show next to the subject. */
function layout(preview: string, title: string, body: string, reason: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f3ee;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preview}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f6f3ee">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td bgcolor="${GREEN}" height="6" style="height:6px;line-height:6px;font-size:0;border-radius:12px 12px 0 0;">&nbsp;</td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:32px;border-radius:0 0 12px 12px;">
<a href="${SITE}" style="text-decoration:none;"><img src="${SITE}/logo_proper.png" width="161" height="44" alt="Zypdrive" style="display:block;border:0;${FONT}font-size:24px;font-weight:700;color:${GREEN};"></a>
<h1 style="margin:28px 0 16px;${FONT}font-size:24px;line-height:32px;font-weight:700;color:${INK};">${title}</h1>
${body}
</td></tr>
<tr><td align="center" style="padding:24px 16px 0;${FONT}font-size:13px;line-height:21px;color:${MUTED};">
<strong style="color:${INK};">Zypdrive</strong><br>
Electric scooter subscriptions in Udupi, Manipal and Bengaluru<br>
${link("mailto:contact@zypdrive.com", "contact@zypdrive.com")} &nbsp;&middot;&nbsp; ${link("tel:+919108721342", "+91 91087 21342")}<br>
${link(SITE, "Website")} &nbsp;&middot;&nbsp; ${link("https://www.instagram.com/zypdrive", "Instagram")} &nbsp;&middot;&nbsp; ${link("https://wa.link/3vijz3", "WhatsApp")} &nbsp;&middot;&nbsp; ${link(`${SITE}/terms`, "Terms")}
<p style="margin:16px 0 0;font-size:12px;line-height:18px;">${reason}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export function codeEmail(code: string): string {
  return layout(
    "Enter this code on your Zypdrive profile. It works for 10 minutes.",
    "Confirm your work email",
    paragraph("Enter this code on your Zypdrive profile to confirm your work email for the Corporate plan.") +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
<tr><td align="center" bgcolor="#e8f5f1" style="padding:20px 8px;border-radius:10px;font-family:Menlo,Consolas,'Courier New',monospace;font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;color:${GREEN};">${escapeHtml(code)}</td></tr>
</table>` +
      paragraph("The code works for <strong>10 minutes</strong>. Never share it: our team will not ask you for it."),
    "You got this because someone entered this address on zypdrive.com. If that wasn't you, ignore this email.",
  );
}

export function riderCheckEmail(loginEmail: string, workEmail: string, companyApproved: boolean): string {
  const row = (name: string, value: string) =>
    `<tr><td style="padding:10px 12px 10px 0;border-bottom:1px solid #e7e2da;${FONT}font-size:14px;line-height:20px;color:${MUTED};" valign="top">${name}</td>` +
    `<td style="padding:10px 0;border-bottom:1px solid #e7e2da;${FONT}font-size:14px;line-height:20px;font-weight:600;color:${INK};word-break:break-all;" valign="top">${escapeHtml(value)}</td></tr>`;
  return layout(
    `${escapeHtml(workEmail)} is ready for your final check.`,
    "A corporate rider is ready to check",
    paragraph("This rider confirmed their work email. Do the final check, then turn on payment.") +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px;">` +
      row("Login email", loginEmail) +
      row("Work email", workEmail) +
      row("Company", workEmail.split("@")[1] ?? "") +
      row("Company status", companyApproved ? "Already approved" : "Not approved yet") +
      `</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${GREEN}" style="border-radius:8px;">
<a href="${SITE}/admin" style="display:inline-block;padding:14px 28px;${FONT}font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;">Open admin</a>
</td></tr></table>`,
    "Internal alert for the Zypdrive team.",
  );
}
