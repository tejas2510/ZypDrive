import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { cashfreeMode, openOrders, refundableOrders, settleOrder, settleRefunds } from "../_shared/cashfree.ts";
import { paymentHelpEmail, rentEmail, sendEmail, type Struggling, teamPaymentHelpEmail, teamRentEmail, TEAM_EMAIL } from "../_shared/email.ts";

type Due = { user_id: string; login_email: string; rent_due: number; next_due: string; days_late: number; step: number };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Offers help to riders who tried to pay but did not finish, and tells the team. */
async function offerPaymentHelp(db: SupabaseClient, waiting: string[]) {
  const { data, error } = await db.rpc("take_payment_help", { p_waiting: waiting });
  if (error) throw error;
  const riders = data as Struggling[];
  for (const r of riders) {
    const mail = paymentHelpEmail(r.amount);
    await sendEmail(r.login_email, mail.subject, mail.text, mail.html).catch((e) => console.error("payment help email failed", e));
    // The email service allows only a few a second.
    await new Promise((done) => setTimeout(done, 600));
  }
  if (!riders.length) return;
  const mail = teamPaymentHelpEmail(riders);
  await sendEmail(TEAM_EMAIL, mail.subject, mail.text, mail.html).catch((e) => console.error("team payment help email failed", e));
}

// Emails riders whose rent is due or late, then sends the team one list. The server's timer calls this a few times a day
// (server/rent-reminders.sh). Each step is recorded, so calling it again never sends the same reminder twice.
Deno.serve(async (req) => {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (req.headers.get("Authorization") !== `Bearer ${key}`) return json({ error: "unauthorized" }, 401);

  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, key);
    // First pick up any online payment we were not told about, so nobody who has paid is reminded.
    const waiting: string[] = [];
    for (const o of await openOrders(db)) {
      const result = await settleOrder(db, o.order_id).catch((e) => console.error("order check failed", o.order_id, e));
      // Also when we could not find out: never tell someone who may have paid that they did not.
      if (result !== "unpaid") waiting.push(o.order_id);
    }
    if (cashfreeMode === "live") await offerPaymentHelp(db, waiting).catch((e) => console.error("payment help failed", e));
    if (cashfreeMode !== "off") {
      for (const id of await refundableOrders(db)) {
        await settleRefunds(db, id).catch((e) => console.error("refund check failed", id, e));
      }
    }

    const { data, error } = await db.rpc("rent_reminders_due");
    if (error) throw error;

    let sent = 0;
    let failed = 0;
    for (const r of data as Due[]) {
      const step = { user_id: r.user_id, due_on: r.next_due, step: r.step };
      // Recorded first, so two runs at once cannot both send it. Taken back if the email fails, so the next run tries again.
      const { error: taken } = await db.from("rent_reminders").insert(step);
      if (taken?.code === "23505") continue;
      if (taken) throw taken;
      try {
        // A rider without an email is only on the team's list below, once for each step like everyone else.
        if (r.login_email.includes("@")) {
          const mail = rentEmail(r.rent_due, r.next_due, r.days_late);
          await sendEmail(r.login_email, mail.subject, mail.text, mail.html);
        }
        sent++;
      } catch (e) {
        failed++;
        console.error("rent reminder failed", e);
        const { error: undoError } = await db.from("rent_reminders").delete().match(step);
        if (undoError) throw undoError;
      }
      // The email service allows only a few a second.
      await new Promise((done) => setTimeout(done, 600));
    }

    if (sent > 0) {
      const { data: rents, error: rentsError } = await db.rpc("admin_rents");
      if (rentsError) throw rentsError;
      const mail = teamRentEmail((rents as (Due & { payment_claimed: boolean })[]).filter((r) => r.rent_due > 0 && r.days_late >= -7));
      await sendEmail(TEAM_EMAIL, mail.subject, mail.text, mail.html).catch((e) => console.error("team rent email failed", e));
    }
    return json({ sent, failed });
  } catch (e) {
    console.error("rent-reminders error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
