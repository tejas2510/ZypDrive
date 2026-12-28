import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { isHuman } from "../_shared/captcha.ts";
import { sendPasswordReset } from "../_shared/password-reset.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

async function handle(email: string) {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: allowed, error } = await db.rpc("allow_password_reset", { p_email: email });
  if (error) throw error;
  if (allowed) await sendPasswordReset(db, email);
}

// Open to anyone, so the answer is always the same and comes back at once: it must not reveal who has an account.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  const body = await req.json().catch(() => ({}));
  if (!(await isHuman(body?.captcha).catch(() => false))) {
    return new Response(JSON.stringify({ error: "captcha" }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const email = String(body?.email ?? "").trim().toLowerCase();
  if (email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    EdgeRuntime.waitUntil(handle(email).catch((e) => console.error("password-reset", e?.message ?? e)));
  }
  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
