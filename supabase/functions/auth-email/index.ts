import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { passwordChangedEmail, sendEmail, signupCodeEmail, SITE, verifyEmail } from "../_shared/email.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const refuse = (status: number, message: string) => json({ error: { http_code: status, message } }, status);

// The login server calls this when it has an email to send: sign-up codes, codes for a rider who adds their first email,
// and "your password was changed". Password resets have their own function, and nothing else on the site needs one.
Deno.serve(async (req) => {
  const raw = await req.text();
  let event: { user: { email: string; new_email?: string }; email_data: { token: string; token_new?: string; email_action_type: string } };
  try {
    // The signature proves the call came from our login server.
    const secret = Deno.env.get("SEND_EMAIL_HOOK_SECRET")!.replace("v1,whsec_", "");
    event = new Webhook(secret).verify(raw, Object.fromEntries(req.headers)) as typeof event;
  } catch {
    return refuse(401, "bad signature");
  }

  const { token, email_action_type } = event.email_data;
  if (email_action_type === "password_changed_notification") {
    // The password has already changed, so a failed email must not turn that into an error.
    await sendEmail(
      event.user.email,
      "Your Zypdrive password was changed",
      `The password for your Zypdrive account was just changed.\n\nIf this wasn't you, choose a new one now: ${SITE}/login`,
      passwordChangedEmail(),
    ).catch((e) => console.error("password alert failed", e));
    return json({});
  }
  // Only for an account without an email. Changing an email stays with our team.
  const adding = email_action_type === "email_change" && !event.user.email && !!event.user.new_email;
  if (adding) {
    const code = token || event.email_data.token_new!;
    try {
      await sendEmail(
        event.user.new_email,
        `${code} is your Zypdrive code`,
        `Your code to verify this email for Zypdrive is ${code}. It works for 1 hour.\n\nIf you did not ask for this, ignore this email.`,
        verifyEmail(code),
      );
      return json({});
    } catch (e) {
      console.error("verify email failed", e);
      return refuse(500, "We could not send your code. Please try again in a minute.");
    }
  }
  if (email_action_type !== "signup") return refuse(400, "This email is not available.");
  try {
    await sendEmail(
      event.user.email,
      `${token} is your Zypdrive code`,
      `Your Zypdrive sign-up code is ${token}. It works for 1 hour.\n\nIf you did not create an account, ignore this email.`,
      signupCodeEmail(token),
    );
    return json({});
  } catch (e) {
    console.error("sign-up code email failed", e);
    return refuse(500, "We could not send your code. Please try again in a minute.");
  }
});
