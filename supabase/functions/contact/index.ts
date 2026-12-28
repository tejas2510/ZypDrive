import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { isHuman } from "../_shared/captcha.ts";
import { contactEmail, sendEmail, SITE, TEAM_EMAIL } from "../_shared/email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// The free email plan allows 100 a day, and riders need those for their codes.
const ALERTS_A_DAY = 20;

// The contact form. Open to anyone, so it checks for bots and limits how much one sender can write.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const text = (v: unknown) => String(v ?? "").trim();
    const name = text(body.name);
    const email = text(body.email).toLowerCase();
    const phone = text(body.phone);
    const message = text(body.message);
    if (
      !name || name.length > 100 || !message || message.length > 2000 || (!email && !phone) ||
      (email && (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) ||
      (phone && !/^[0-9+\-\s()]{7,20}$/.test(phone))
    ) {
      return json({ error: "bad_request" }, 400);
    }
    if (!(await isHuman(body.captcha))) return json({ error: "captcha" }, 403);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: saved, error } = await db.rpc("add_contact_message", {
      p_name: name,
      p_email: email,
      p_phone: phone || null,
      p_message: message,
    });
    if (error) throw error;
    if (!saved) return json({ error: "too_many" }, 429);

    // Already saved, so a failed alert must not fail the form.
    try {
      const { data: today, error: countError } = await db
        .from("contact_messages")
        .select("id")
        .gt("created_at", new Date(Date.now() - 86_400_000).toISOString())
        .limit(ALERTS_A_DAY + 1);
      if (countError) throw countError;
      if (today.length <= ALERTS_A_DAY) {
        await sendEmail(
          TEAM_EMAIL,
          `Website message from ${name.replace(/\s+/g, " ")}`,
          `${name}\n${email || "No email"}\n${phone || "No phone"}\n\n${message}\n\n${SITE}/admin`,
          contactEmail(name, email, phone, message, today.length === ALERTS_A_DAY),
          { replyTo: email || TEAM_EMAIL },
        );
      }
    } catch (e) {
      console.error("contact alert failed", e);
    }
    return json({ ok: true });
  } catch (e) {
    console.error("contact error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
