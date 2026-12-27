import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { documentsEmail, sendEmail, SITE, TEAM_EMAIL } from "../_shared/email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = "rider-documents";
const TYPES = ["company_id", "gig_profile", "address_proof"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// A rider's own details and uploads. Actions: save_details, start_upload, finish_upload.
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

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const files = db.storage.from(BUCKET);
    const body = await req.json().catch(() => ({}));

    if (body.action === "save_details") {
      const name = String(body.emergency_name ?? "").trim();
      const phone = String(body.emergency_phone ?? "").trim();
      if (!["corporate", "gig"].includes(body.plan)) return json({ error: "Please choose a plan." }, 400);
      if (!name || name.length > 100) return json({ error: "Please enter your emergency contact's name." }, 400);
      if (!/^[0-9+\-\s()]{7,20}$/.test(phone)) return json({ error: "Please enter a valid phone number." }, 400);

      const { data: before } = await db.from("rider_details").select("plan").eq("user_id", user.id).maybeSingle();
      const { error } = await db.from("rider_details").upsert(
        {
          user_id: user.id,
          plan: body.plan,
          emergency_name: name,
          emergency_phone: phone,
          address_differs: body.address_differs === true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
      if (error) throw error;
      if (before && before.plan !== body.plan) {
        // A different plan needs different checks, so the team must do the final check again.
        const { error: offError } = await db
          .from("rider_payments")
          .update({ enabled: false, updated_at: new Date().toISOString() })
          .eq("user_id", user.id);
        if (offError) throw offError;
      }
      return json({ ok: true });
    }

    if (!TYPES.includes(body.type)) return json({ error: "bad_request" }, 400);
    const { data: current, error: readError } = await db
      .from("rider_documents")
      .select("path, status")
      .eq("user_id", user.id)
      .eq("type", body.type)
      .maybeSingle();
    if (readError) throw readError;
    if (current?.status === "approved") return json({ error: "This document is already approved." }, 400);
    const folder = `${user.id}/${body.type}/`;

    if (body.action === "start_upload") {
      const { data, error } = await files.createSignedUploadUrl(`${folder}${crypto.randomUUID()}`);
      if (error) throw error;
      return json({ path: data.path, token: data.token });
    }

    if (body.action === "finish_upload") {
      const path = String(body.path ?? "");
      if (!path.startsWith(folder) || path.includes("..")) return json({ error: "bad_request" }, 400);
      const { data: info, error: infoError } = await files.info(path);
      if (infoError || !info) return json({ error: "The file did not arrive. Please try again." }, 400);

      const { error } = await db.from("rider_documents").upsert(
        { user_id: user.id, type: body.type, path, status: "pending", reason: null, uploaded_at: new Date().toISOString() },
        { onConflict: "user_id,type" },
      );
      if (error) throw error;
      if (current && current.path !== path) await files.remove([current.path]);

      const { data: rows, error: ridersError } = await db.rpc("admin_riders").eq("user_id", user.id);
      if (ridersError) throw ridersError;
      if (rows?.[0]?.documents_status === "pending") {
        // Everything needed is in. The upload is already saved, so a failed alert must not fail the request.
        await sendEmail(
          TEAM_EMAIL,
          `Documents to check: ${user.email}`,
          `${user.email} has uploaded all their documents.\n\nCheck them here: ${SITE}/admin`,
          documentsEmail(user.email ?? "", rows[0].plan),
        ).catch((e) => console.error("documents team alert failed", e));
      }
      return json({ ok: true });
    }

    return json({ error: "bad_request" }, 400);
  } catch (e) {
    console.error("documents error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
