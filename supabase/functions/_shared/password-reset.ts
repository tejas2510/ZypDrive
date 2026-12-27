import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { resetEmail, sendEmail, SITE } from "./email.ts";

/** Emails a reset link. Throws if the account does not exist or the email could not be sent. */
export async function sendPasswordReset(db: SupabaseClient, email: string) {
  const { data, error } = await db.auth.admin.generateLink({ type: "recovery", email });
  if (error) throw error;
  // Our own page uses the token only when the form is submitted, so mail scanners that open links cannot spend it.
  const url = `${SITE}/reset-password?token_hash=${encodeURIComponent(data.properties.hashed_token)}`;
  await sendEmail(
    email,
    "Reset your Zypdrive password",
    `Set a new Zypdrive password here: ${url}\n\nThe link works once and expires soon.\n\n` +
      `If you did not ask for this, ignore this email. Your password stays the same.`,
    resetEmail(url),
  );
}
