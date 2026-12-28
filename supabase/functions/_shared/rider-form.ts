import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { documentsEmail, sendEmail, SITE, TEAM_EMAIL } from "./email.ts";

const BUCKET = "rider-documents";
const TYPES = ["company_id", "gig_profile", "address_proof"];
const PHONE = /^[0-9+\-\s()]{10,20}$/;

/**
 * A rider's details and uploads, filled in by the rider or by the team for them.
 * Actions: save_details, start_upload, finish_upload. The caller must have checked who is asking.
 */
export async function riderForm(
  db: SupabaseClient,
  rider: { id: string; email?: string },
  // deno-lint-ignore no-explicit-any
  body: any,
  alertTeam: boolean,
): Promise<{ status: number; [key: string]: unknown }> {
  const files = db.storage.from(BUCKET);

  if (body.action === "save_details") {
    const name = String(body.emergency_name ?? "").trim();
    const emergencyPhone = String(body.emergency_phone ?? "").trim();
    const phone = String(body.phone ?? "").trim();
    if (!["corporate", "gig"].includes(body.plan)) return { status: 400, error: "Please choose a plan." };
    if (!name || name.length > 100) return { status: 400, error: "Please enter your emergency contact's name." };
    if (!PHONE.test(phone)) return { status: 400, error: "Please enter your phone number." };
    if (!PHONE.test(emergencyPhone)) return { status: 400, error: "Please enter a valid phone number for your emergency contact." };
    if (phone.replace(/\D/g, "").slice(-10) === emergencyPhone.replace(/\D/g, "").slice(-10)) {
      return { status: 400, error: "Your emergency contact needs a different phone number from yours." };
    }

    const [{ data: before }, { data: rent, error: rentError }] = await Promise.all([
      db.from("rider_details").select("plan").eq("user_id", rider.id).maybeSingle(),
      db.from("rider_payments").select("started_on, ended_on").eq("user_id", rider.id).maybeSingle(),
    ]);
    if (rentError) throw rentError;
    // With a scooter, changing plan changes the rent, so only the team can do it.
    const riding = !!rent?.started_on && !rent.ended_on;
    if (riding && alertTeam && before && before.plan !== body.plan) {
      return { status: 400, error: "You already have a scooter. To change your plan, call us on +91 91087 21342." };
    }
    const { error } = await db.from("rider_details").upsert(
      {
        user_id: rider.id,
        plan: body.plan,
        phone,
        emergency_name: name,
        emergency_phone: emergencyPhone,
        address_differs: body.address_differs === true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (error) throw error;
    if (before && before.plan !== body.plan && !riding) {
      // A different plan needs different checks, so an approval is cleared. A rejection stays.
      const { error: decisionError } = await db
        .from("rider_payments")
        .update({ decision: null, updated_at: new Date().toISOString() })
        .eq("user_id", rider.id)
        .eq("decision", "approved");
      if (decisionError) throw decisionError;
    }
    return { status: 200, ok: true };
  }

  if (!TYPES.includes(body.type)) return { status: 400, error: "bad_request" };
  const { data: current, error: readError } = await db
    .from("rider_documents")
    .select("path, status")
    .eq("user_id", rider.id)
    .eq("type", body.type)
    .maybeSingle();
  if (readError) throw readError;
  if (current?.status === "approved") return { status: 400, error: "This document is already approved." };
  const folder = `${rider.id}/${body.type}/`;

  if (body.action === "start_upload") {
    const { data, error } = await files.createSignedUploadUrl(`${folder}${crypto.randomUUID()}`);
    if (error) throw error;
    return { status: 200, path: data.path, token: data.token };
  }

  if (body.action === "finish_upload") {
    const path = String(body.path ?? "");
    if (!path.startsWith(folder) || path.includes("..")) return { status: 400, error: "bad_request" };
    const { data: info, error: infoError } = await files.info(path);
    if (infoError || !info) return { status: 400, error: "The file did not arrive. Please try again." };

    const { error } = await db.from("rider_documents").upsert(
      { user_id: rider.id, type: body.type, path, status: "pending", reason: null, uploaded_at: new Date().toISOString() },
      { onConflict: "user_id,type" },
    );
    if (error) throw error;
    if (current && current.path !== path) await files.remove([current.path]);

    const { data: rows, error: ridersError } = await db.rpc("admin_riders").eq("user_id", rider.id);
    if (ridersError) throw ridersError;
    if (alertTeam && rows?.[0]?.documents_status === "pending") {
      // Everything needed is in. The upload is already saved, so a failed alert must not fail the request.
      await sendEmail(
        TEAM_EMAIL,
        `Documents to check: ${rider.email}`,
        `${rider.email} has uploaded all their documents.\n\nCheck them here: ${SITE}/admin`,
        documentsEmail(rider.email ?? "", rows[0].plan),
      ).catch((e) => console.error("documents team alert failed", e));
    }
    return { status: 200, ok: true };
  }

  return { status: 400, error: "bad_request" };
}
