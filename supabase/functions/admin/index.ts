import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { DOCUMENT_NAMES, documentRejectedEmail, sendEmail, SITE } from "../_shared/email.ts";
import { sendPasswordReset } from "../_shared/password-reset.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const KYC_STATUSES = ["Not Started", "In Review", "Approved", "Declined"];
const COMPANY_STATUSES = ["pending", "approved", "blocked"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Only call this on a token that auth.getUser() has already accepted.
function assuranceLevel(token: string): string | undefined {
  const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(payload)).aal;
}

// Didit's photo links expire after about 4 hours, so ask for the result again instead of using the saved copy.
async function freshDecision(sessionId: string): Promise<unknown> {
  const res = await fetch(`https://verification.didit.me/v3/session/${encodeURIComponent(sessionId)}/decision/`, {
    headers: { "x-api-key": Deno.env.get("DIDIT_API_KEY")!, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`didit ${res.status}: ${await res.text()}`);
  return await res.json();
}

// What is left to spend on ID checks, in US dollars. Null when Didit cannot be reached.
async function diditBalance(): Promise<number | null> {
  try {
    const res = await fetch("https://verification.didit.me/v3/billing/balance/", {
      headers: { "x-api-key": Deno.env.get("DIDIT_API_KEY")! },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`didit balance ${res.status}`);
    const balance = Number((await res.json()).balance);
    return Number.isFinite(balance) ? balance : null;
  } catch (e) {
    console.error("didit balance failed", e);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData, error: userError } = await supabase.auth.getUser();
    const me = userData?.user;
    if (userError || !me) return json({ error: "unauthorized" }, 401);

    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const isAdmin = async (id: string) => {
      const { data, error } = await db.from("admins").select("user_id").eq("user_id", id).maybeSingle();
      if (error) throw error;
      return !!data;
    };
    if (!(await isAdmin(me.id))) return json({ error: "forbidden" }, 403);
    if (assuranceLevel(authHeader.replace(/^Bearer /i, "")) !== "aal2") return json({ error: "mfa_required" }, 403);

    // Logged before the change is made, so nothing can happen without a line in the log.
    const log = async (action: string, target?: string, value?: unknown) => {
      const { error } = await db.from("admin_log").insert({
        admin_email: me.email,
        action,
        target,
        value: value === undefined ? null : String(value),
      });
      if (error) throw error;
    };

    const { action, user_id, domain, value, type, path, reason } = await req.json().catch(() => ({}));

    if (action === "overview") {
      const balance = diditBalance();
      // shortcut: newest 1,000 riders and 200 messages and log lines, add paging when there are more
      const results = await Promise.all([
        db.rpc("admin_riders"),
        db.from("company_domains").select("domain, status, created_at").order("created_at", { ascending: false }),
        db.from("contact_messages").select("*").order("created_at", { ascending: false }).limit(200),
        db.from("admin_log").select("*").order("id", { ascending: false }).limit(200),
      ]);
      for (const { error } of results) if (error) throw error;
      const [riders, companies, messages, logLines] = results.map((r) => r.data);
      return json({ riders, companies, messages, log: logLines, didit_balance: await balance });
    }

    if (action === "set_company") {
      if (typeof domain !== "string" || !COMPANY_STATUSES.includes(value)) return json({ error: "bad_request" }, 400);
      await log(action, domain, value);
      const { error } = await db.from("company_domains").update({ status: value }).eq("domain", domain);
      if (error) throw error;
      return json({ ok: true });
    }

    // Everything below acts on one rider.
    const { data: target } = await db.auth.admin.getUserById(String(user_id));
    const rider = target?.user;
    if (!rider) return json({ error: "Rider not found." }, 404);

    switch (action) {
      case "view_kyc": {
        await log(action, rider.email);
        const { data, error } = await db
          .from("kyc_verifications")
          .select("status, reason, session_id, decision")
          .eq("user_id", rider.id)
          .maybeSingle();
        if (error) throw error;
        if (!data?.session_id) return json({ kyc: null });
        const fresh = await freshDecision(data.session_id).catch((e) => {
          console.error("didit decision failed", e);
          return null;
        });
        return json({
          kyc: { status: data.status, reason: data.reason, fresh: !!fresh, decision: fresh ?? data.decision },
        });
      }
      case "view_documents": {
        await log(action, rider.email);
        const { data, error } = await db
          .from("rider_documents")
          .select("type, path, status, reason, uploaded_at")
          .eq("user_id", rider.id)
          .order("type");
        if (error) throw error;
        const documents = await Promise.all(
          data.map(async (d) => {
            const files = db.storage.from("rider-documents");
            const [{ data: link }, { data: info }] = await Promise.all([files.createSignedUrl(d.path, 300), files.info(d.path)]);
            return { ...d, url: link?.signedUrl ?? null, is_pdf: info?.contentType === "application/pdf" };
          }),
        );
        return json({ documents });
      }
      case "review_document": {
        const why = String(reason ?? "").trim();
        if (!DOCUMENT_NAMES[type] || !["approved", "rejected"].includes(value) || (value === "rejected" && !why)) {
          return json({ error: "bad_request" }, 400);
        }
        await log(action, rider.email, `${type}: ${value}${value === "rejected" ? ` (${why})` : ""}`);
        // Matching the path makes sure the file being judged is the one the admin looked at.
        const { data, error } = await db
          .from("rider_documents")
          .update({ status: value, reason: value === "rejected" ? why : null })
          .eq("user_id", rider.id)
          .eq("type", type)
          .eq("path", String(path))
          .select("type");
        if (error) throw error;
        if (!data.length) return json({ error: "The rider has replaced this file. Please open it again." }, 409);
        if (value === "rejected") {
          await sendEmail(
            rider.email!,
            `Please upload your ${DOCUMENT_NAMES[type]} again`,
            `We could not accept the ${DOCUMENT_NAMES[type]} you uploaded.\n\nReason: ${why}\n\nUpload it again: ${SITE}/profile`,
            documentRejectedEmail(type, why),
          ).catch((e) => console.error("document email failed", e));
        }
        return json({ ok: true });
      }
      case "set_payment": {
        if (typeof value !== "boolean") return json({ error: "bad_request" }, 400);
        await log(action, rider.email, value);
        const { error } = await db
          .from("rider_payments")
          .upsert({ user_id: rider.id, enabled: value, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        if (error) throw error;
        return json({ ok: true });
      }
      case "set_kyc": {
        if (!KYC_STATUSES.includes(value)) return json({ error: "bad_request" }, 400);
        await log(action, rider.email, value);
        const { error } = await db
          .from("kyc_verifications")
          .upsert({ user_id: rider.id, status: value, reason: null }, { onConflict: "user_id" });
        if (error) throw error;
        return json({ ok: true });
      }
      case "reset_password": {
        await log(action, rider.email);
        await sendPasswordReset(db, rider.email!);
        return json({ ok: true });
      }
      case "set_email":
      case "set_blocked": {
        if (await isAdmin(rider.id)) return json({ error: "Admin accounts can only be changed in Supabase." }, 400);
        if (action === "set_email" ? typeof value !== "string" || !value.includes("@") : typeof value !== "boolean") {
          return json({ error: "bad_request" }, 400);
        }
        await log(action, rider.email, value);
        const { error } = await db.auth.admin.updateUserById(
          rider.id,
          action === "set_email"
            ? { email: value.trim(), email_confirm: true }
            : { ban_duration: value ? "876000h" : "none" },
        );
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      default:
        return json({ error: "bad_request" }, 400);
    }
  } catch (e) {
    console.error("admin error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
