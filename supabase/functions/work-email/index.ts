import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { codeEmail, riderCheckEmail } from "./template.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FROM = "Zypdrive <verify@zypdrive.com>";
const TEAM_EMAIL = "contact@zypdrive.com";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Lower-cased and without a "+tag", so one mailbox counts as one work email.
function normalise(raw: unknown): string | null {
  const email = String(raw ?? "").trim().toLowerCase().replace(/\+[^@]*@/, "@");
  return email.length <= 254 && /^[a-z0-9._%'-]+@([a-z0-9-]+\.)+[a-z]{2,}$/.test(email) ? email : null;
}

async function sendEmail(to: string, subject: string, text: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
      "Content-Type": "application/json",
      "User-Agent": "zypdrive/1.0",
    },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: [TEAM_EMAIL], subject, text, html }),
  });
  if (!res.ok) throw new Error(`resend ${res.status}: ${await res.text()}`);
}

// POST { email } sends a code. POST { code } confirms it.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
    );
    const { data: userData, error: userError } = await supabase.auth.getUser();
    const user = userData?.user;
    if (userError || !user) return json({ error: "unauthorized" }, 401);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const body = await req.json().catch(() => ({}));

    if (body?.code !== undefined) {
      const { data: result, error } = await admin.rpc("confirm_work_email_code", {
        p_user_id: user.id,
        p_code: String(body.code),
      });
      if (error) throw error;
      if (result !== "approved" && result !== "pending") return json({ result });

      const [{ data: row }, { data: payment }] = await Promise.all([
        admin.from("work_email_verifications").select("email").eq("user_id", user.id).single(),
        admin.from("rider_payments").select("enabled").eq("user_id", user.id).maybeSingle(),
      ]);
      if (!payment?.enabled) {
        // The rider is already saved, so a failed alert must not fail the request.
        await sendEmail(
          TEAM_EMAIL,
          `Corporate rider to check: ${row?.email}`,
          `${user.email} confirmed the work email ${row?.email}.` +
            (result === "pending" ? " This company is not approved yet." : "") +
            `\n\nDo the final check and turn on payment here: https://www.zypdrive.com/admin`,
          riderCheckEmail(user.email ?? "", row?.email ?? "", result === "approved"),
        ).catch((e) => console.error("work-email team alert failed", e));
      }
      return json({ result });
    }

    const email = normalise(body?.email);
    if (!email) return json({ result: "invalid_email" });

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    const { data: result, error } = await admin.rpc("create_work_email_code", {
      p_user_id: user.id,
      p_email: email,
      p_code: code,
    });
    if (error) throw error;
    if (result === "ok") {
      await sendEmail(
        email,
        `${code} is your Zypdrive code`,
        `Your Zypdrive work email code is ${code}. It works for 10 minutes.\n\n` +
          `If you did not ask for this, ignore this email.`,
        codeEmail(code),
      );
    }
    return json({ result });
  } catch (e) {
    console.error("work-email error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
