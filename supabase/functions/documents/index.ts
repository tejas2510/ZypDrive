import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { handoverPhotos } from "../_shared/handover.ts";
import { riderFiles } from "../_shared/rider-files.ts";
import { riderForm } from "../_shared/rider-form.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// A rider's own details and uploads. Actions: save_details, start_upload, finish_upload, view_handover.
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
    const body = await req.json().catch(() => ({}));

    if (body.action === "view_handover") {
      const [handover, papers, { data: team, error }] = await Promise.all([
        handoverPhotos(db, user.id),
        riderFiles(db, user.id),
        db.from("rider_payments").select("handover_note").eq("user_id", user.id).maybeSingle(),
      ]);
      if (error) throw error;
      return json({ photos: handover, files: papers, note: team?.handover_note ?? null });
    }

    const { status, ...reply } = await riderForm(db, user, body, true);
    return json(reply, status);
  } catch (e) {
    console.error("documents error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
