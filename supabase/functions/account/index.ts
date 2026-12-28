import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { accountDeletedEmail, sendEmail } from "../_shared/email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// A rider deleting their own account, with their files here and their ID photos at Didit.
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
    const body = await req.json().catch(() => ({}));
    if (body.action !== "delete" || body.confirm !== "DELETE") return json({ error: "bad_request" }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: allowed, error: allowedError } = await db.rpc("can_delete_account", { p_user_id: user.id });
    if (allowedError) throw allowedError;
    if (!allowed) return json({ result: "has_records" });

    // Didit first: if it cannot delete the ID photos, nothing here is deleted yet and the rider can try again.
    const { data: kyc, error: kycError } = await db
      .from("kyc_verifications")
      .select("session_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (kycError) throw kycError;
    if (kyc?.session_id) {
      const res = await fetch(`https://verification.didit.me/v3/session/${encodeURIComponent(kyc.session_id)}/delete/`, {
        method: "DELETE",
        headers: { "x-api-key": Deno.env.get("DIDIT_API_KEY")! },
        signal: AbortSignal.timeout(20_000),
      });
      // 404 means it is already gone.
      if (!res.ok && res.status !== 404) throw new Error(`didit delete ${res.status}: ${await res.text()}`);
    }

    for (const [bucket, folders] of [
      ["rider-documents", ["company_id", "gig_profile", "address_proof", "files"].map((f) => `${user.id}/${f}`)],
      ["handover", [user.id]],
    ] as [string, string[]][]) {
      for (const folder of folders) {
        const { data: found, error } = await db.storage.from(bucket).list(folder, { limit: 1000 });
        if (error) throw error;
        if (!found.length) continue;
        const { error: removeError } = await db.storage.from(bucket).remove(found.map((f) => `${folder}/${f.name}`));
        if (removeError) throw removeError;
      }
    }

    const { error: deleteError } = await db.auth.admin.deleteUser(user.id);
    if (deleteError) throw deleteError;
    // The email address is left out on purpose: they asked us to forget them.
    const { error: logError } = await db.from("admin_log").insert({ admin_email: "rider", action: "delete_account", target: user.id });
    if (logError) console.error("delete log failed", logError);
    await sendEmail(
      user.email!,
      "Your Zypdrive account is deleted",
      "Your Zypdrive account, documents and ID check are deleted, as you asked.\n\nIf this wasn't you, reply to this email.",
      accountDeletedEmail(),
    ).catch((e) => console.error("delete email failed", e));
    return json({ result: "ok" });
  } catch (e) {
    console.error("account error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
