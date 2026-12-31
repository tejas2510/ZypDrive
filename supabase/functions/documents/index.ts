import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { claimEmail, loginName, sendEmail, SITE, TEAM_EMAIL } from "../_shared/email.ts";
import { findInvoice } from "../_shared/invoice.ts";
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

// A rider's own details and uploads. Actions: save_details, start_upload, finish_upload, view_upload, view_invoice, view_handover, claim_payment.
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

    if (body.action === "view_upload") {
      // The path comes from their own row, never from the request, so nobody can open someone else's file.
      const { data: doc, error } = await db
        .from("rider_documents")
        .select("path")
        .eq("user_id", user.id)
        .eq("type", String(body.type ?? ""))
        .maybeSingle();
      if (error) throw error;
      if (!doc) return json({ error: "We couldn't find that file. Please upload it again." }, 400);
      const files = db.storage.from("rider-documents");
      const [{ data: link, error: linkError }, { data: info }] = await Promise.all([files.createSignedUrl(doc.path, 300), files.info(doc.path)]);
      if (linkError) throw linkError;
      return json({ url: link.signedUrl, is_pdf: info?.contentType === "application/pdf" });
    }

    if (body.action === "view_invoice") {
      const file = await findInvoice(db, String(body.id ?? ""), user.id);
      return file ? json(file) : json({ error: "We couldn't find that invoice." }, 400);
    }

    if (body.action === "claim_payment") {
      const { data: result, error } = await db.rpc("claim_payment", {
        p_user_id: user.id,
        p_method: String(body.method ?? ""),
        p_reference: String(body.reference ?? ""),
      });
      if (error) throw error;
      if (result === "ok") {
        const { data: claim, error: claimError } = await db
          .from("payment_claims")
          .select("amount, method, reference")
          .eq("user_id", user.id)
          .eq("status", "pending")
          .single();
        if (claimError) throw claimError;
        // Already saved, so a failed alert must not fail the request.
        await sendEmail(
          TEAM_EMAIL,
          `Payment to confirm: ₹${claim.amount} from ${loginName(user)}`,
          `${loginName(user)} says they paid ₹${claim.amount}. Payment ID: ${claim.reference}.\n\nCheck your bank, then confirm it here: ${SITE}/admin`,
          claimEmail(loginName(user), claim.amount, claim.method, claim.reference),
        ).catch((e) => console.error("payment alert failed", e));
      }
      return json({ result });
    }

    const { status, ...reply } = await riderForm(db, user, body, true);
    return json(reply, status);
  } catch (e) {
    console.error("documents error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
