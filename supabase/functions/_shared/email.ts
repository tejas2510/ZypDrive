// Branded HTML for outgoing email. Tables and inline styles on purpose: many email apps ignore anything newer.

export const SITE = "https://www.zypdrive.com";
export const TEAM_EMAIL = "contact@zypdrive.com";
const FROM = "Zypdrive <verify@zypdrive.com>";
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
<a href="${SITE}" style="text-decoration:none;"><img src="${SITE}/email-logo.png" width="161" height="44" alt="Zypdrive" style="display:block;border:0;${FONT}font-size:24px;font-weight:700;color:${GREEN};"></a>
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

const button = (href: string, text: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${GREEN}" style="border-radius:8px;">
<a href="${href}" style="display:inline-block;padding:14px 28px;${FONT}font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;">${text}</a>
</td></tr></table>`;

export function resetEmail(url: string): string {
  const safeUrl = escapeHtml(url);
  return layout(
    "Use this link to choose a new password.",
    "Reset your password",
    paragraph("Tap the button to choose a new password for your Zypdrive account.") +
      button(safeUrl, "Choose a new password") +
      `<p style="margin:24px 0 0;${FONT}font-size:14px;line-height:21px;color:${MUTED};">The link works once and expires soon. If the button does not work, open this link:<br><a href="${safeUrl}" style="color:${GREEN};word-break:break-all;">${safeUrl}</a></p>`,
    "You got this because someone asked to reset the password for this address on zypdrive.com. If that wasn't you, ignore this email. Your password stays the same.",
  );
}

/** A reason typed by the team, with its line breaks kept. */
const reasonHtml = (reason: string) => escapeHtml(reason).replace(/\n/g, "<br>");

/** The ID check results a rider is emailed about. Any other status sends nothing. */
export const KYC_EMAILS: Record<string, { subject: string; intro: string; action: string; path: string }> = {
  Approved: {
    subject: "Your ID check is approved",
    intro: "Good news: your ID check is approved. Next, add your details and documents on your profile.",
    action: "Open my profile",
    path: "/profile",
  },
  Declined: {
    subject: "Your ID check was not successful",
    intro: "We could not confirm your identity this time. You can try again with clear photos in good light.",
    action: "Try again",
    path: "/kyc",
  },
  Resubmitted: {
    subject: "Your ID check needs another look",
    intro: "Some details need to be sent again before we can finish your ID check.",
    action: "Continue my ID check",
    path: "/kyc",
  },
};

export function kycEmail(status: string, reason: string | null): string {
  const { subject, intro, action, path } = KYC_EMAILS[status];
  return layout(
    intro,
    subject,
    paragraph(intro) +
      (reason ? paragraph(`<strong>Reason:</strong> ${escapeHtml(reason)}`) : "") +
      button(`${SITE}${path}`, action),
    "You got this because you did an ID check on zypdrive.com. Questions? Just reply to this email.",
  );
}

const codeBox = (code: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
<tr><td align="center" bgcolor="#e8f5f1" style="padding:20px 8px;border-radius:10px;font-family:Menlo,Consolas,'Courier New',monospace;font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;color:${GREEN};">${escapeHtml(code)}</td></tr>
</table>`;

export function passwordChangedEmail(): string {
  return layout(
    "If this wasn't you, set a new password now.",
    "Your password was changed",
    paragraph("The password for your Zypdrive account was just changed.") +
      paragraph("<strong>If this was you,</strong> there is nothing to do.") +
      paragraph("<strong>If it wasn't,</strong> choose a new password straight away and reply to this email.") +
      button(`${SITE}/login`, "Go to sign in"),
    "You got this because the password for this address changed on zypdrive.com.",
  );
}

export function accountDeletedEmail(): string {
  return layout(
    "Your account, documents and ID check are gone.",
    "Your account is deleted",
    paragraph("We have deleted your Zypdrive account, your documents and your ID check, as you asked.") +
      paragraph("Copies in our backups are removed within 30 days. If this wasn't you, reply to this email."),
    "You got this because the account for this address was deleted on zypdrive.com.",
  );
}

export function verifyEmail(code: string): string {
  return layout(
    "Enter this code to verify your email.",
    "Verify your email",
    paragraph("Enter this code on your Zypdrive account page. After that, your bills and rent reminders come to this email.") +
      codeBox(code) +
      paragraph("The code works for <strong>1 hour</strong>. Never share it: our team will not ask you for it."),
    "You got this because someone added this address to an account on zypdrive.com. If that wasn't you, ignore this email.",
  );
}

export function signupCodeEmail(code: string): string {
  return layout(
    "Enter this code to finish creating your account.",
    "Confirm your email",
    paragraph("Welcome to Zypdrive! Enter this code on the website to finish creating your account.") +
      codeBox(code) +
      paragraph("The code works for <strong>1 hour</strong>. Never share it: our team will not ask you for it."),
    "You got this because someone created an account with this address on zypdrive.com. If that wasn't you, ignore this email.",
  );
}

const facts = (items: [string, string][]) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px;">` +
  items
    .map(
      ([name, value]) =>
        `<tr><td style="padding:10px 12px 10px 0;border-bottom:1px solid #e7e2da;${FONT}font-size:14px;line-height:20px;color:${MUTED};" valign="top">${name}</td>` +
        `<td style="padding:10px 0;border-bottom:1px solid #e7e2da;${FONT}font-size:14px;line-height:20px;font-weight:600;color:${INK};word-break:break-all;" valign="top">${escapeHtml(value)}</td></tr>`,
    )
    .join("") +
  `</table>`;

export function documentsEmail(loginEmail: string): string {
  return layout(
    `${escapeHtml(loginEmail)} has uploaded all their documents.`,
    "A rider's documents are ready to check",
    paragraph("This rider has uploaded everything we need.") +
      facts([["Rider", loginEmail]]) +
      button(`${SITE}/admin`, "Open admin"),
    "Internal alert for the Zypdrive team.",
  );
}

export const DOCUMENT_NAMES: Record<string, string> = {
  company_id: "work proof",
  gig_profile: "delivery app profile",
  address_proof: "current address proof",
};

export function documentRejectedEmail(type: string, reason: string): string {
  const name = DOCUMENT_NAMES[type];
  return layout(
    `Please upload your ${name} again.`,
    `Please upload your ${name} again`,
    paragraph(`We could not accept the ${name} you uploaded.`) +
      paragraph(`<strong>Reason:</strong> ${escapeHtml(reason)}`) +
      button(`${SITE}/profile`, "Upload it again"),
    "You got this because you uploaded a document on zypdrive.com. Questions? Just reply to this email.",
  );
}

/** The team's decision after checking a rider. */
export const DECISION_EMAILS: Record<string, { subject: string; intro: string }> = {
  approved: {
    subject: "Congratulations! Your Zypdrive scooter is on its way",
    intro: "Congratulations! You have finished every step and we have approved you. We will contact you soon to arrange your scooter delivery.",
  },
  rejected: {
    subject: "We could not approve your Zypdrive application",
    intro: "We have checked your details and cannot approve your application. If you have already paid, we will refund you in full.",
  },
};

export function decisionEmail(value: string, reason: string | null, items: [string, string][] = []): string {
  const { subject, intro } = DECISION_EMAILS[value];
  return layout(
    intro,
    subject,
    paragraph(intro) +
      (reason ? paragraph(`<strong>Reason:</strong> ${reasonHtml(reason)}`) : "") +
      (items.length ? facts(items) : "") +
      button(`${SITE}/profile`, "Open my account"),
    "You got this because you applied for a scooter on zypdrive.com. Questions? Just reply to this email.",
  );
}

const PAYMENT_NAMES: Record<string, string> = { first: "First month and onboarding fee", rent: "Monthly rent", other: "Other" };
const METHOD_NAMES: Record<string, string> = { upi: "UPI", bank: "Bank transfer", cash: "Cash", online: "Card or net banking" };

export type PaymentLine = {
  amount: number;
  is_refund: boolean;
  purpose: string;
  method: string;
  reference: string | null;
  paid_on: string;
};

export function receipt(p: PaymentLine, invoice = false): { subject: string; text: string; html: string } {
  const amount = `₹${p.amount.toLocaleString("en-IN")}`;
  const subject = p.is_refund ? `We refunded you ${amount}` : `We received your payment of ${amount}`;
  const lines: [string, string][] = [
    ["Amount", amount],
    ["For", PAYMENT_NAMES[p.purpose]],
    [p.is_refund ? "Sent by" : "Paid by", METHOD_NAMES[p.method]],
    ...(p.reference ? [["Reference", p.reference] as [string, string]] : []),
    ["Date", p.paid_on.split("-").reverse().join("-")],
  ];
  const attached = invoice ? "Your invoice is attached. You can also download it from your profile." : "";
  const wrong = "If any of this looks wrong, reply to this email.";
  return {
    subject,
    text: `${subject}.\n\n${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${attached ? `${attached}\n\n` : ""}${wrong}`,
    html: layout(
      subject,
      subject,
      facts(lines) + (attached ? paragraph(attached) : "") + paragraph(wrong) + button(`${SITE}/profile`, "Open my profile"),
      "You got this because you have an account on zypdrive.com. Questions? Just reply to this email.",
    ),
  };
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const shortDay = (iso: string) => iso.split("-").reverse().join("-");
const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/** A rider's monthly rent. `daysLate` is below 0 before the due date. */
export function rentEmail(amount: number, dueOn: string, daysLate: number): { subject: string; text: string; html: string } {
  const subject = daysLate > 0
    ? `Your Zypdrive rent is ${days(daysLate)} late`
    : daysLate === 0
      ? "Your Zypdrive rent is due today"
      : `Your Zypdrive rent is due in ${days(-daysLate)}`;
  const intro = daysLate > 0 ? "We have not received your scooter rent yet. Please pay it now." : "It's time to pay your scooter rent for the next month.";
  const paid = "Already paid? Reply to this email with the payment ID.";
  return {
    subject,
    text: `${subject}.\n\n${intro}\n\nAmount: ${rupees(amount)}\nDue on: ${shortDay(dueOn)}\n\nPay here: ${SITE}/profile\n\n${paid}`,
    html: layout(
      `${rupees(amount)}, due on ${shortDay(dueOn)}.`,
      subject,
      paragraph(intro) + facts([["Amount", rupees(amount)], ["Due on", shortDay(dueOn)]]) + button(`${SITE}/profile`, "Pay my rent") +
        `<p style="margin:24px 0 0;${FONT}font-size:14px;line-height:21px;color:${MUTED};">${paid}</p>`,
      "You got this because you rent a scooter from Zypdrive. Trouble paying? Reply to this email and we will help.",
    ),
  };
}

type TeamRent = { login_email: string; rent_due: number; next_due: string; days_late: number; payment_claimed: boolean };

/** One list for the team: who is late, and who is due in the next few days. */
export function teamRentEmail(rents: TeamRent[]): { subject: string; text: string; html: string } {
  const late = rents.filter((r) => r.days_late > 0);
  const soon = rents.filter((r) => r.days_late <= 0);
  const owed = late.reduce((sum, r) => sum + r.rent_due, 0);
  const subject = late.length
    ? `Rent: ${late.length} late, ${rupees(owed)} owed`
    : `Rent: ${soon.length} due soon`;
  const line = (r: TeamRent) =>
    `${rupees(r.rent_due)}, ${r.payment_claimed ? "says they paid, check your bank" : r.days_late > 0 ? `${days(r.days_late)} late` : r.days_late === 0 ? "due today" : `due ${shortDay(r.next_due)}`}`;
  const list = (title: string, items: TeamRent[]) =>
    items.length ? paragraph(`<strong>${title}</strong>`) + facts(items.map((r) => [escapeHtml(r.login_email), line(r)])) : "";
  return {
    subject,
    text: `${rents.map((r) => `${r.login_email}: ${line(r)}`).join("\n")}\n\n${SITE}/admin`,
    html: layout(
      subject,
      subject,
      list("Late", late) + list("Due soon", soon) + button(`${SITE}/admin`, "Open admin"),
      "Internal alert for the Zypdrive team. Riders listed by email were emailed too. Message the ones listed by mobile number yourself.",
    ),
  };
}

export function deliveredEmail(startedOn: string, rent: number, nextDue: string): string {
  return layout(
    `Your first month started on ${shortDay(startedOn)}.`,
    "Your scooter is with you",
    paragraph("Enjoy the ride! Your subscription has started, and your first month is already paid.") +
      facts([["Started on", shortDay(startedOn)], ["Next rent", rupees(rent)], ["Due on", shortDay(nextDue)]]) +
      paragraph("Rent is due on the same day every month. We will remind you by email.") +
      button(`${SITE}/profile`, "Open my account"),
    "You got this because we handed you a Zypdrive scooter. Questions? Just reply to this email.",
  );
}

/** Tells the team a rider says they have paid. */
export function claimEmail(loginEmail: string, amount: number, method: string, reference: string): string {
  return layout(
    `Check your bank for ₹${amount.toLocaleString("en-IN")}.`,
    "A rider says they have paid",
    paragraph("Look for this payment in your bank or UPI app. Then confirm it in admin.") +
      facts([
        ["Rider", loginEmail],
        ["Amount", `₹${amount.toLocaleString("en-IN")}`],
        ["Paid by", METHOD_NAMES[method]],
        ["Payment ID", reference],
      ]) +
      button(`${SITE}/admin`, "Open admin"),
    "Internal alert for the Zypdrive team.",
  );
}

/** Tells the team a rider has made their first payment online and is waiting to be approved. */
export function paidOnlineEmail(loginEmail: string, p: PaymentLine): string {
  return layout(
    `They paid ₹${p.amount.toLocaleString("en-IN")} and are waiting for you.`,
    "A rider paid online",
    paragraph("Cashfree has confirmed this payment, so there is nothing to look for in your bank. Check the rider's details, then approve or reject them.") +
      facts([
        ["Rider", loginEmail],
        ["Amount", `₹${p.amount.toLocaleString("en-IN")}`],
        ["Paid by", METHOD_NAMES[p.method]],
        ["Cashfree payment ID", p.reference ?? ""],
      ]) +
      button(`${SITE}/admin`, "Open admin"),
    "Internal alert for the Zypdrive team.",
  );
}

/** Tells the team that Cashfree took a different amount than we asked for. We did not count the payment. */
export function wrongAmountEmail(loginEmail: string, amount: number, paid: string, orderId: string, reference: string): { subject: string; text: string; html: string } {
  const subject = `Please check a payment from ${loginEmail}`;
  const intro = `We asked for ${rupees(amount)}, but Cashfree reports a different amount, so we did not count this payment.`;
  const next = "Look it up in Cashfree. Then refund it there, or add it by hand in admin.";
  return {
    subject,
    text: `${intro}\n\nCashfree reports: ${paid}\nOrder: ${orderId}\nPayment ID: ${reference}\n\n${next}\n\n${SITE}/admin`,
    html: layout(intro, "A payment has the wrong amount", paragraph(intro) + paragraph(next) +
      facts([["Rider", loginEmail], ["We asked for", rupees(amount)], ["Cashfree reports", paid], ["Cashfree order", orderId], ["Cashfree payment ID", reference]]) +
      button(`${SITE}/admin`, "Open admin"), "Internal alert for the Zypdrive team."),
  };
}

/** For a rider who opened the payment page but did not finish. */
export function paymentHelpEmail(amount: number): { subject: string; text: string; html: string } {
  const subject = "Need help with your payment?";
  const intro = `You started paying ${rupees(amount)} for your Zypdrive scooter, but the payment did not finish.`;
  const safe = "If money left your account, don't worry. Your bank sends it back by itself.";
  const help = "Stuck? Reply to this email, or call or WhatsApp us on +91 91087 21342.";
  return {
    subject,
    text: `${intro}\n\nTry again here: ${SITE}/profile\n\n${safe}\n\n${help}`,
    html: layout(intro, subject, paragraph(intro) + paragraph(safe) + button(`${SITE}/profile`, "Finish my payment") + `<div style="height:24px"></div>${paragraph(help)}`,
      "You got this because you tried to pay on zypdrive.com. We only send it once a week at most."),
  };
}

export type Struggling = { login_email: string; phone: string | null; amount: number; tried_at: string };

/** Tells the team who tried to pay and stopped, so they can call. */
export function teamPaymentHelpEmail(riders: Struggling[]): { subject: string; text: string; html: string } {
  const subject = riders.length === 1 ? `${riders[0].login_email} tried to pay but didn't finish` : `${riders.length} riders tried to pay but didn't finish`;
  const line = (r: Struggling) =>
    `${rupees(r.amount)}, ${new Date(r.tried_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}, phone ${r.phone ?? "not given"}`;
  return {
    subject,
    text: `${riders.map((r) => `${r.login_email}: ${line(r)}`).join("\n")}\n\nWe emailed those who have an email. A quick call may help too.\n\n${SITE}/admin`,
    html: layout(
      "A quick call may help them finish.",
      riders.length === 1 ? "A rider didn't finish paying" : "Riders who didn't finish paying",
      paragraph("They opened the payment page but have not paid. We emailed those who have an email. A quick call may help too.") +
        facts(riders.map((r) => [escapeHtml(r.login_email), escapeHtml(line(r))])) + button(`${SITE}/admin`, "Open admin"),
      "Internal alert for the Zypdrive team.",
    ),
  };
}

export function claimRejectedEmail(reason: string): string {
  return layout(
    "Please check the payment ID and send it again.",
    "We could not find your payment",
    paragraph("We looked for your payment and could not confirm it.") +
      paragraph(`<strong>Reason:</strong> ${escapeHtml(reason)}`) +
      paragraph("If money left your account, reply to this email with a screenshot of the payment.") +
      button(`${SITE}/profile`, "Check my payment"),
    "You got this because you sent a payment ID on zypdrive.com.",
  );
}

export function payDetailsChangedEmail(adminEmail: string, items: [string, string][]): string {
  return layout(
    "Riders now see new payment details.",
    "Your payment details were changed",
    paragraph(`${escapeHtml(adminEmail)} changed where riders send money. If this was not your team, change them back now and reset that admin's password.`) +
      facts(items) +
      button(`${SITE}/admin`, "Open admin"),
    "Security alert for the Zypdrive team.",
  );
}

/** A message from the website's contact form. `last` is true when no more alerts are sent today. */
export function contactEmail(name: string, email: string, phone: string, message: string, last: boolean): string {
  return layout(
    escapeHtml(message.slice(0, 120)),
    "New message from the website",
    facts([["Name", name], ["Email", email || "Not given"], ["Phone", phone || "Not given"]]) +
      paragraph(reasonHtml(message)) +
      (email ? paragraph("Reply to this email to answer them.") : "") +
      (last ? paragraph("<strong>You have had many messages today.</strong> Any more will be in admin only, without an email.") : "") +
      button(`${SITE}/admin`, "Open admin"),
    "Internal alert for the Zypdrive team. The message was typed by a visitor, so be careful with any links in it.",
  );
}

/** What a rider signs in with: their email, or their mobile number while they have none. */
export const loginName = (user: { email?: string; phone?: string }) => user.email || `+${user.phone}`;

/** Throws when it could not be sent, also for a rider who has no email. */
export async function sendEmail(to: string | undefined, subject: string, text: string, html: string, { replyTo = TEAM_EMAIL, file = null as { name: string; pdf: string } | null } = {}) {
  if (!to?.includes("@")) throw new Error("no email address");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
      "Content-Type": "application/json",
      "User-Agent": "zypdrive/1.0",
    },
    body: JSON.stringify({
      from: FROM,
      to: [to],
      reply_to: [replyTo],
      subject,
      text,
      html,
      // Only real files. A logo sent along with the email shows up as an attachment in some mail apps.
      ...(file && { attachments: [{ filename: file.name, content_type: "application/pdf", content: file.pdf }] }),
    }),
  });
  if (!res.ok) throw new Error(`resend ${res.status}: ${await res.text()}`);
}
