import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import {
  claimRejectedEmail,
  DECISION_EMAILS,
  decisionEmail,
  deliveredEmail,
  DOCUMENT_NAMES,
  documentRejectedEmail,
  loginName,
  payDetailsChangedEmail,
  receipt,
  rentEmail,
  sendEmail,
  SITE,
  TEAM_EMAIL,
} from "../_shared/email.ts";
import { cashfreeMode } from "../_shared/cashfree.ts";
import { HANDOVER_BUCKET, handoverPhotos } from "../_shared/handover.ts";
import { maskAadhaar } from "../_shared/mask-aadhaar.ts";
import { findInvoice, type InvoiceFile, issueInvoice } from "../_shared/invoice.ts";
import { riderFiles } from "../_shared/rider-files.ts";
import { riderForm } from "../_shared/rider-form.ts";
import { sendPasswordReset } from "../_shared/password-reset.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const KYC_STATUSES = ["Not Started", "In Review", "Approved", "Declined"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Easy to read out loud: no 0, O, 1, I or L.
function randomLetters(length: number): string {
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(length)), (n) => letters[n % letters.length]).join("");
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

    const body = await req.json().catch(() => ({}));
    const { action, user_id, value, type, path, reason, coupon, payment, settings } = body;

    if (action === "overview") {
      const balance = diditBalance();
      // shortcut: newest 1,000 riders and invoices, and 200 messages and log lines, add paging when there are more
      const results = await Promise.all([
        db.rpc("admin_riders"),
        db.from("contact_messages").select("*").order("created_at", { ascending: false }).limit(200),
        db.from("admin_log").select("*").order("id", { ascending: false }).limit(200),
        db.from("coupons").select("*").order("created_at", { ascending: false }),
        db.from("payment_settings").select("payee_name, upi_id, bank_name, account_name, account_number, ifsc, gst_on, monthly_price, onboarding_fee, business_name, business_address, gstin, sac, rent_reminders_on, rent_steps, rent_repeat").maybeSingle(),
        db.rpc("admin_same_person"),
        db.from("invoices").select("id, number, issued_on, taxable, half_gst, buyer, cancelled_at").order("created_at", { ascending: false }).limit(1000),
        db.rpc("admin_rents"),
        db.from("coupon_riders").select("code"),
        db.from("changes").select("key, n"),
      ]);
      for (const { error } of results) if (error) throw error;
      const [riders, messages, logLines, coupons, payment_settings, same_person, invoices, rents, coupon_uses, changes] = results.map((r) => r.data);
      return json({ riders, messages, log: logLines, coupons, payment_settings, same_person, invoices, rents, coupon_uses, changes, didit_balance: await balance, cashfree: cashfreeMode });
    }

    if (action === "add_coupon") {
      const c = coupon ?? {};
      const code = String(c.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") || "ZYP" + randomLetters(6);
      const lastDay = c.last_day || null;
      if (code.length < 4 || code.length > 20) return json({ error: "A code needs 4 to 20 letters or numbers." }, 400);
      const percent = c.unit === "percent";
      const appliesTo = c.applies_to ?? "rent";
      if (!["rent", "fee", "both", "bill"].includes(appliesTo)) return json({ error: "bad_request" }, 400);
      const { data: found, error: pricesError } = await db.rpc("prices");
      if (pricesError) throw pricesError;
      const prices = found[0];
      // 100% off everything would leave no first payment to confirm.
      const most = percent ? (["both", "bill"].includes(appliesTo) ? 99 : 100) : ["rent", "bill"].includes(appliesTo) ? prices.monthly_price - 1 : prices.fee;
      if (!Number.isInteger(c.amount) || c.amount < 1 || c.amount > most) {
        return json({ error: `The discount must be between ${percent ? `1% and ${most}%` : `₹1 and ₹${most.toLocaleString("en-IN")}`}.` }, 400);
      }
      if (!Number.isInteger(c.max_riders) || c.max_riders < 1 || c.max_riders > 100000) {
        return json({ error: "Enter how many riders can use it." }, 400);
      }
      const onlyEmail = String(c.only_email ?? "").replace(/\s/g, "").toLowerCase() || null;
      if (
        typeof c.every_month !== "boolean" ||
        (lastDay && !/^\d{4}-\d{2}-\d{2}$/.test(lastDay))
      ) {
        return json({ error: "bad_request" }, 400);
      }
      if (onlyEmail && !onlyEmail.includes("@") && !/^\+\d{8,15}$/.test(onlyEmail)) return json({ error: "Please check the rider's email or mobile number." }, 400);
      const discount = percent ? `${c.amount}%` : `₹${c.amount}`;
      await log(action, code, `${discount} off ${{ rent: "the rent", fee: "the onboarding fee", both: "the rent and the onboarding fee", bill: "the first bill" }[appliesTo as string]}${["fee", "bill"].includes(appliesTo) ? "" : c.every_month ? ", every month" : ", first month"}, for ${onlyEmail ?? `${c.max_riders} riders`}`);
      const { error } = await db.from("coupons").insert({
        code,
        rupees_off: percent ? null : c.amount,
        percent_off: percent ? c.amount : null,
        every_month: !["fee", "bill"].includes(appliesTo) && c.every_month,
        applies_to: appliesTo,
        max_riders: c.max_riders,
        only_email: onlyEmail,
        last_day: lastDay,
      });
      if (error?.code === "23505") return json({ error: `${code} already exists. Please choose another code.` }, 400);
      if (error) throw error;
      return json({ ok: true, code });
    }

    if (action === "set_gst") {
      if (typeof value !== "boolean") return json({ error: "bad_request" }, 400);
      await log(action, undefined, value ? "on" : "off");
      const { error } = await db.from("payment_settings").upsert({ only_row: true, gst_on: value }, { onConflict: "only_row" });
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "save_prices") {
      const { monthly_price, onboarding_fee } = settings ?? {};
      const whole = (n: unknown, low: number) => Number.isInteger(n) && (n as number) >= low && (n as number) <= 50000;
      if (!whole(monthly_price, 1000)) return json({ error: "The monthly price must be between ₹1,000 and ₹50,000, without paise." }, 400);
      if (!whole(onboarding_fee, 1)) return json({ error: "The onboarding fee must be between ₹1 and ₹50,000, without paise." }, 400);
      await log(action, undefined, `₹${monthly_price} a month, ₹${onboarding_fee} onboarding fee`);
      const { error } = await db.from("payment_settings").upsert({ only_row: true, monthly_price, onboarding_fee }, { onConflict: "only_row" });
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "download_invoice") {
      await log(action, undefined, String(value));
      const file = await findInvoice(db, String(value));
      return file ? json(file) : json({ error: "Invoice not found." }, 404);
    }

    if (action === "save_reminders") {
      const steps = settings?.rent_steps;
      const repeat = settings?.rent_repeat;
      const whole = (n: unknown, low: number, high: number) => Number.isInteger(n) && (n as number) >= low && (n as number) <= high;
      if (typeof settings?.rent_reminders_on !== "boolean" || !Array.isArray(steps) || !steps.length || steps.length > 20 || !steps.every((n) => whole(n, -20, 60)) || !whole(repeat, 0, 60)) {
        return json({ error: "Please check the days. Use whole numbers: up to 20 days before, and up to 60 days after." }, 400);
      }
      const rent_steps = [...new Set(steps as number[])].sort((a, b) => a - b);
      await log(action, settings.rent_reminders_on ? "on" : "off", `${rent_steps.join(", ")}, then every ${repeat}`);
      const { error } = await db
        .from("payment_settings")
        .upsert({ only_row: true, rent_reminders_on: settings.rent_reminders_on, rent_steps, rent_repeat: repeat }, { onConflict: "only_row" });
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "save_business") {
      const text = (v: unknown) => String(v ?? "").trim();
      const next = {
        business_name: text(settings?.business_name) || null,
        business_address: text(settings?.business_address) || null,
        gstin: text(settings?.gstin).replace(/\s/g, "").toUpperCase() || null,
        sac: text(settings?.sac) || "9973",
      };
      if (!next.business_name || !next.business_address) return json({ error: "Enter the business name and address." }, 400);
      if (next.business_name.length > 100 || next.business_address.length > 300) return json({ error: "One of these is too long." }, 400);
      // Invoices show CGST and SGST, which only fits a business and riders in the same state.
      if (next.gstin && !/^29[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(next.gstin)) {
        return json({ error: "Please check the GST number. It has 15 characters and starts with 29 for Karnataka." }, 400);
      }
      if (!/^99[0-9]{2,4}$/.test(next.sac)) return json({ error: "Please check the service code. It is 4 to 6 digits and starts with 99." }, 400);
      await log(action, next.business_name, next.gstin ?? "no GST number");
      const { error } = await db.from("payment_settings").upsert({ only_row: true, ...next }, { onConflict: "only_row" });
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "save_payment_settings") {
      const text = (v: unknown) => String(v ?? "").trim() || null;
      const next = {
        payee_name: text(settings?.payee_name),
        upi_id: text(settings?.upi_id),
        bank_name: text(settings?.bank_name),
        account_name: text(settings?.account_name),
        account_number: text(String(settings?.account_number ?? "").replace(/\s/g, "")),
        ifsc: text(String(settings?.ifsc ?? "").toUpperCase()),
      };
      if (Object.values(next).some((v) => v && v.length > 100)) return json({ error: "One of these is too long." }, 400);
      if (next.upi_id && !/^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9]+$/.test(next.upi_id)) {
        return json({ error: "That UPI ID does not look right. It looks like name@bank." }, 400);
      }
      if (next.upi_id && !next.payee_name) return json({ error: "Enter the name riders see when they pay by UPI." }, 400);
      const bank = [next.bank_name, next.account_name, next.account_number, next.ifsc];
      if (bank.some(Boolean) && !bank.every(Boolean)) return json({ error: "Fill in all four bank boxes, or leave all four empty." }, 400);
      if (next.account_number && !/^[0-9]{6,20}$/.test(next.account_number)) return json({ error: "Please check the account number." }, 400);
      if (next.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(next.ifsc)) return json({ error: "Please check the IFSC. It has 11 characters, like ABCD0123456." }, 400);

      const last4 = next.account_number && `account ending ${next.account_number.slice(-4)}`;
      await log(action, next.upi_id ?? undefined, last4 ?? "no bank account");
      const { error } = await db
        .from("payment_settings")
        .upsert({ only_row: true, ...next, updated_at: new Date().toISOString() }, { onConflict: "only_row" });
      if (error) throw error;
      // A changed account is how payments get stolen, so the team always hears about it.
      await sendEmail(
        TEAM_EMAIL,
        "Your payment details were changed",
        `${me.email} changed where riders send money. UPI: ${next.upi_id ?? "none"}. Bank: ${last4 ?? "none"}.\n\nIf this was not your team, change them back now: ${SITE}/admin`,
        payDetailsChangedEmail(me.email ?? "", [["UPI ID", next.upi_id ?? "None"], ["Bank account", last4 ?? "None"]]),
      ).catch((e) => console.error("payment details alert failed", e));
      return json({ ok: true });
    }

    if (action === "set_coupon") {
      if (typeof value !== "boolean") return json({ error: "bad_request" }, 400);
      await log(action, String(coupon), value ? "on" : "off");
      const { error } = await db.from("coupons").update({ active: value }).eq("code", String(coupon));
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "delete_coupon") {
      const { data, error } = await db.rpc("delete_coupon", { p_code: String(coupon) });
      if (error) throw error;
      if (!data) return json({ error: "A rider has this code or paid with it, so it can only be turned off." }, 400);
      await log(action, String(coupon));
      return json({ ok: true });
    }

    // The payment is already saved, so a failed invoice must not fail the request. The team can make it again from the payment line.
    const tryInvoice = (id: string) =>
      issueInvoice(db, id).catch((e): { result: string; file: InvoiceFile | null } => {
        console.error("invoice failed", e);
        return { result: "failed", file: null };
      });

    // Everything below acts on one rider.
    const { data: target } = await db.auth.admin.getUserById(String(user_id));
    const rider = target?.user;
    if (!rider) return json({ error: "Rider not found." }, 404);
    const who = loginName(rider);

    const saveRider = async (changes: Record<string, unknown>) => {
      const { error } = await db
        .from("rider_payments")
        .upsert({ user_id: rider.id, ...changes, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) throw error;
    };
    const files = db.storage.from("rider-documents");

    switch (action) {
      case "view_kyc": {
        await log(action, who);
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
          kyc: { status: data.status, reason: data.reason, fresh: !!fresh, decision: maskAadhaar(fresh ?? data.decision) },
        });
      }
      case "view_documents": {
        await log(action, who);
        const { data, error } = await db
          .from("rider_documents")
          .select("type, path, status, reason, uploaded_at")
          .eq("user_id", rider.id)
          .order("type");
        if (error) throw error;
        const documents = await Promise.all(
          data.map(async (d) => {
            const [{ data: link }, { data: info }] = await Promise.all([files.createSignedUrl(d.path, 300), files.info(d.path)]);
            return { ...d, url: link?.signedUrl ?? null, is_pdf: info?.contentType === "application/pdf" };
          }),
        );
        return json({ documents });
      }
      case "view_details": {
        await log(action, who);
        const [details, documents] = await Promise.all([
          db
            .from("rider_details")
            .select("phone, emergency_name, emergency_phone, address_differs")
            .eq("user_id", rider.id)
            .maybeSingle(),
          db.from("rider_documents").select("type, status, reason").eq("user_id", rider.id),
        ]);
        if (details.error || documents.error) throw details.error ?? documents.error;
        return json({ details: details.data, documents: documents.data });
      }
      // The team filling in the rider's own form for them.
      case "save_details":
      case "start_upload":
      case "finish_upload": {
        await log(action, who, type);
        const { status, ...reply } = await riderForm(db, rider, body, false);
        return json(reply, status);
      }
      case "review_document": {
        const why = String(reason ?? "").trim();
        if (!DOCUMENT_NAMES[type] || !["approved", "rejected"].includes(value) || (value === "rejected" && !why)) {
          return json({ error: "bad_request" }, 400);
        }
        await log(action, who, `${type}: ${value}${value === "rejected" ? ` (${why})` : ""}`);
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
      case "set_payment_blocked": {
        if (typeof value !== "boolean") return json({ error: "bad_request" }, 400);
        await log(action, who, value);
        await saveRider({ blocked: value });
        return json({ ok: true });
      }
      // The team met the rider and saw their papers. This replaces the online ID check and the uploads.
      case "set_verified_in_person": {
        if (typeof value !== "boolean") return json({ error: "bad_request" }, 400);
        await log(action, who, value);
        await saveRider({ verified_in_person: value });
        return json({ ok: true });
      }
      // For a licence our team saw, or found to be missing. It decides which scooters the rider may get.
      case "set_licence": {
        if (typeof value !== "boolean") return json({ error: "bad_request" }, 400);
        await log(action, who, value);
        await saveRider({ has_licence: value });
        return json({ ok: true });
      }
      case "view_payments": {
        await log(action, who);
        const { data, error } = await db
          .from("payments")
          .select("id, amount, is_refund, purpose, method, reference, paid_on, settles, recorded_by, removed_at")
          .eq("user_id", rider.id)
          .order("created_at");
        if (error) throw error;
        const { data: claim, error: claimError } = await db
          .from("payment_claims")
          .select("id, amount, method, reference, created_at")
          .eq("user_id", rider.id)
          .eq("status", "pending")
          .maybeSingle();
        if (claimError) throw claimError;
        return json({ payments: data, claim });
      }
      case "confirm_claim": {
        const amount = body.amount;
        if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) return json({ error: "Enter the amount in whole rupees." }, 400);
        await log(action, who, `₹${amount}`);
        const { data: result, error } = await db.rpc("confirm_claim", {
          p_id: String(value),
          p_user_id: rider.id,
          p_amount: amount,
          p_admin: me.email,
        });
        if (error) throw error;
        if (result === "gone") return json({ error: "This payment was already handled. Please refresh." }, 409);
        if (result === "used") return json({ error: "That payment ID is already recorded, here or for another rider." }, 400);
        const { data: paid, error: paidError } = await db
          .from("payments")
          .select("id, amount, is_refund, purpose, method, reference, paid_on")
          .eq("user_id", rider.id)
          .is("removed_at", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .single();
        if (paidError) throw paidError;
        // Already saved, so a failed email must not fail the request.
        const invoice = await tryInvoice(paid.id);
        const mail = receipt(paid, !!invoice.file);
        const emailed = await sendEmail(rider.email!, mail.subject, mail.text, mail.html, { file: invoice.file }).then(() => true, (e) => {
          console.error("receipt email failed", e);
          return false;
        });
        return json({ ok: true, emailed, invoice: invoice.result });
      }
      case "reject_claim": {
        const why = String(reason ?? "").trim();
        if (!why || why.length > 300) return json({ error: "Please give a reason." }, 400);
        await log(action, who, why);
        const { data, error } = await db
          .from("payment_claims")
          .update({ status: "rejected", reason: why })
          .eq("id", String(value))
          .eq("user_id", rider.id)
          .eq("status", "pending")
          .select("id");
        if (error) throw error;
        if (!data.length) return json({ error: "This payment was already handled. Please refresh." }, 409);
        await sendEmail(
          rider.email!,
          "We could not find your payment",
          `We could not confirm your payment.\n\nReason: ${why}\n\nCheck it here: ${SITE}/profile`,
          claimRejectedEmail(why),
        ).catch((e) => console.error("claim email failed", e));
        return json({ ok: true });
      }
      // The scooter was handed over. Rent is due on this day of every month.
      case "set_delivered": {
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "2020-01-01" || value > today) {
          return json({ error: "Please check the date. It cannot be in the future." }, 400);
        }
        const { data: before, error } = await db.from("rider_payments").select("decision, started_on, ended_on").eq("user_id", rider.id).maybeSingle();
        if (error) throw error;
        if (before?.decision !== "approved") return json({ error: "Approve this rider first." }, 400);
        if (before.ended_on && value > before.ended_on) return json({ error: "That is after the day the scooter was returned." }, 400);
        const { data: rows, error: riderError } = await db.rpc("admin_riders").eq("user_id", rider.id);
        if (riderError) throw riderError;
        const lowSpeed = !before.started_on && !rows[0].has_licence;
        if (lowSpeed && body.low_speed !== true) {
          return json({ error: "This rider has no driving licence on record. Only give them a low-speed scooter." }, 400);
        }
        await log(action, who, `${value}${lowSpeed ? ", low-speed scooter, no licence" : ""}`);
        await saveRider({ started_on: value });
        // Only the first time. A corrected date is not news to the rider.
        if (before.started_on) return json({ ok: true, emailed: null });
        const { data: rents, error: rentError } = await db.rpc("admin_rents").eq("user_id", rider.id);
        if (rentError) throw rentError;
        const rent = rents[0];
        const emailed = await sendEmail(
          rider.email!,
          "Your Zypdrive scooter is with you",
          `Enjoy the ride! Your first month started on ${value} and is already paid.\n\nNext rent: ₹${rent.rent_due.toLocaleString("en-IN")}, due on ${rent.next_due}, then on the same day every month.\n\n${SITE}/profile`,
          deliveredEmail(value, rent.rent_due, rent.next_due),
        ).then(() => true, (e) => {
          console.error("delivered email failed", e);
          return false;
        });
        return json({ ok: true, emailed });
      }
      case "remind_rent": {
        const { data: rents, error } = await db.rpc("admin_rents").eq("user_id", rider.id);
        if (error) throw error;
        const rent = rents[0];
        if (!rider.email) return json({ error: "This rider has no email. Message them on WhatsApp instead." }, 400);
        if (!rent?.rent_due) return json({ error: "This rider owes no rent." }, 400);
        if (rent.payment_claimed) return json({ error: "This rider says they paid. Check your bank first." }, 400);
        await log(action, who, `₹${rent.rent_due}`);
        const mail = rentEmail(rent.rent_due, rent.next_due, rent.days_late);
        try {
          await sendEmail(rider.email!, mail.subject, mail.text, mail.html);
        } catch (e) {
          console.error("rent reminder failed", e);
          return json({ error: "The email did not go out. Please try again in a minute." }, 502);
        }
        const { error: noteError } = await db.rpc("note_rent_reminder", { p_user_id: rider.id });
        if (noteError) throw noteError;
        return json({ ok: true });
      }
      // The rider gave the scooter back, so no more rent. null undoes a mistake.
      case "set_returned": {
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const { data: before, error } = await db.from("rider_payments").select("started_on").eq("user_id", rider.id).maybeSingle();
        if (error) throw error;
        if (!before?.started_on) return json({ error: "This rider does not have a scooter yet." }, 400);
        if (value !== null && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < before.started_on || value > today)) {
          return json({ error: "Please check the date. It must be after the delivery, and not in the future." }, 400);
        }
        await log(action, who, value ?? "not returned");
        await saveRider({ ended_on: value });
        return json({ ok: true });
      }
      // Money the team collected or returned itself, by UPI, bank transfer or cash.
      case "add_payment": {
        const p = payment ?? {};
        const reference = String(p.reference ?? "").replace(/\s+/g, "").toUpperCase() || null;
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        if (!Number.isInteger(p.amount) || p.amount < 1 || p.amount > 1000000) {
          return json({ error: "Enter the amount in whole rupees." }, 400);
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(p.paid_on ?? "") || p.paid_on < "2020-01-01" || p.paid_on > today) {
          return json({ error: "Please check the date. It cannot be in the future." }, 400);
        }
        if (reference && reference.length > 60) return json({ error: "That reference number is too long." }, 400);
        if (!["first", "rent", "other"].includes(p.purpose) || !["upi", "bank", "cash", "online"].includes(p.method)) {
          return json({ error: "bad_request" }, 400);
        }
        const used = "That reference number is already recorded, here or for another rider.";
        if (reference) {
          const { data, error } = await db.from("payments").select("id").eq("reference", reference).is("removed_at", null).limit(1);
          if (error) throw error;
          if (data.length) return json({ error: used }, 400);
        }
        const line = {
          amount: p.amount as number,
          is_refund: p.is_refund === true,
          purpose: p.purpose as string,
          method: p.method as string,
          reference,
          paid_on: p.paid_on as string,
        };
        if (line.is_refund) {
          const { data: rows, error } = await db.rpc("admin_riders").eq("user_id", rider.id);
          if (error) throw error;
          const paid = rows[0].paid_total;
          if (line.amount > paid) return json({ error: `This rider has paid ₹${paid.toLocaleString("en-IN")}, so you cannot refund more than that.` }, 400);
        }
        await log(
          action,
          who,
          `${line.is_refund ? "refunded" : "received"} ₹${line.amount} by ${line.method}${reference ? `, ${reference}` : ""}, for ${line.purpose}${p.settles === true ? ", accepted as the full first payment" : ""}`,
        );
        const { data: added, error } = await db
          .from("payments")
          .insert({ ...line, user_id: rider.id, settles: p.settles === true && !line.is_refund, recorded_by: me.email })
          .select("id")
          .single();
        if (error?.code === "23505") return json({ error: used }, 400);
        if (error) throw error;
        const invoice = await tryInvoice(added.id);
        if (p.email_rider !== true) return json({ ok: true, emailed: null, invoice: invoice.result });
        // Already saved, so a failed email must not fail the request.
        const mail = receipt(line, !!invoice.file);
        const emailed = await sendEmail(rider.email!, mail.subject, mail.text, mail.html, { file: invoice.file }).then(() => true, (e) => {
          console.error("receipt email failed", e);
          return false;
        });
        return json({ ok: true, emailed, invoice: invoice.result });
      }
      case "payment_invoice": {
        const { data: own, error } = await db.from("payments").select("id").eq("id", String(value)).eq("user_id", rider.id).maybeSingle();
        if (error) throw error;
        if (!own) return json({ error: "Payment not found." }, 404);
        await log(action, who);
        const { result, file } = await issueInvoice(db, own.id);
        if (file) return json(file);
        return json({
          error: {
            part: "The first payment is not complete yet. The invoice comes with the last part.",
            no_details: "Add your business details under Prices and payment first.",
          }[result] ?? "This payment has no invoice.",
        }, 400);
      }
      case "remove_payment": {
        const { data, error } = await db
          .from("payments")
          .select("amount, is_refund, method")
          .eq("id", String(value))
          .eq("user_id", rider.id)
          .is("removed_at", null)
          .maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "That line is already removed." }, 404);
        await log(action, who, `${data.is_refund ? "refund of" : "payment of"} ₹${data.amount} by ${data.method}`);
        const { error: removeError } = await db
          .from("payments")
          .update({ removed_at: new Date().toISOString() })
          .eq("id", String(value));
        if (removeError) throw removeError;
        return json({ ok: true });
      }
      // After a full refund. Clears the last decision, so the rider goes through payment and our check again.
      case "reopen_payment": {
        await log(action, who);
        const { data, error } = await db.rpc("reopen_payment", { p_user_id: rider.id });
        if (error) throw error;
        if (!data) return json({ error: "This rider has not been refunded in full, or has had a scooter." }, 400);
        return json({ ok: true });
      }
      case "set_decision": {
        const why = String(reason ?? "").trim();
        if (!DECISION_EMAILS[value] || (value === "rejected" && !why) || why.length > 2000) return json({ error: "bad_request" }, 400);
        if (value === "rejected") {
          const { data: now, error } = await db.from("rider_payments").select("started_on, ended_on").eq("user_id", rider.id).maybeSingle();
          if (error) throw error;
          if (now?.started_on && !now.ended_on) return json({ error: "This rider has a scooter. Mark it as returned first." }, 400);
        }
        await log(action, who, `${value}${value === "rejected" ? ` (${why})` : ""}`);
        const note = value === "rejected" ? why : null;
        await saveRider({ decision: value, decision_reason: note });
        // Already saved, so a failed email must not fail the request.
        const { subject, intro } = DECISION_EMAILS[value];
        const items: [string, string][] = [];
        if (value === "approved") {
          const { data: rows, error: rowError } = await db.rpc("admin_riders").eq("user_id", rider.id);
          if (rowError) throw rowError;
          const r = rows[0];
          items.push(["Payment received", `₹${r.paid_total.toLocaleString("en-IN")}`]);
          items.push(["Your month starts", "The day you get your scooter"]);
          if (r.later_months !== null) {
            items.push(["From the second month", `₹${r.later_months.toLocaleString("en-IN")} a month`]);
          }
        }
        const lines = items.map(([k, v]) => `${k}: ${v}`).join("\n");
        const emailed = await sendEmail(
          rider.email!,
          subject,
          `${intro}${note ? `\n\nReason: ${note}` : ""}${lines ? `\n\n${lines}` : ""}\n\n${SITE}/profile`,
          decisionEmail(value, note, items),
        ).then(() => true, (e) => {
          console.error("decision email failed", e);
          return false;
        });
        return json({ ok: true, emailed });
      }
      case "view_handover": {
        await log(action, who);
        return json({ photos: await handoverPhotos(db, rider.id) });
      }
      case "add_handover_photo": {
        await log(action, who);
        const { data, error } = await db.storage.from(HANDOVER_BUCKET).createSignedUploadUrl(`${rider.id}/${crypto.randomUUID()}`);
        if (error) throw error;
        return json({ path: data.path, token: data.token });
      }
      case "remove_handover_photo": {
        if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) return json({ error: "bad_request" }, 400);
        await log(action, who, value);
        const { error } = await db.storage.from(HANDOVER_BUCKET).remove([`${rider.id}/${value}`]);
        if (error) throw error;
        return json({ ok: true });
      }
      case "view_files": {
        await log(action, who);
        return json({ files: await riderFiles(db, rider.id) });
      }
      case "start_file": {
        const { data, error } = await files.createSignedUploadUrl(`${rider.id}/files/${crypto.randomUUID()}`);
        if (error) throw error;
        return json({ path: data.path, token: data.token });
      }
      case "add_file": {
        const name = String(value ?? "").trim();
        const filePath = String(path ?? "");
        if (!name || name.length > 100 || !filePath.startsWith(`${rider.id}/files/`) || filePath.includes("..")) {
          return json({ error: "bad_request" }, 400);
        }
        const { data: info, error: infoError } = await files.info(filePath);
        if (infoError || !info) return json({ error: "The file did not arrive. Please try again." }, 400);
        await log(action, who, name);
        const { error } = await db.from("rider_files").insert({ user_id: rider.id, name, path: filePath });
        if (error) throw error;
        return json({ ok: true });
      }
      case "remove_file": {
        const { data: file, error } = await db
          .from("rider_files")
          .select("name, path")
          .eq("id", String(value))
          .eq("user_id", rider.id)
          .maybeSingle();
        if (error) throw error;
        if (!file) return json({ error: "That file is already gone." }, 404);
        await log(action, who, file.name);
        const { error: fileError } = await files.remove([file.path]);
        if (fileError) throw fileError;
        const { error: rowError } = await db.from("rider_files").delete().eq("id", String(value));
        if (rowError) throw rowError;
        return json({ ok: true });
      }
      case "set_handover_note": {
        if (typeof value !== "string" || value.length > 2000) return json({ error: "bad_request" }, 400);
        await log(action, who, value);
        await saveRider({ handover_note: value.trim() || null });
        return json({ ok: true });
      }
      case "set_kyc": {
        if (!KYC_STATUSES.includes(value)) return json({ error: "bad_request" }, 400);
        await log(action, who, value);
        const { error } = await db
          .from("kyc_verifications")
          .upsert({ user_id: rider.id, status: value, reason: null }, { onConflict: "user_id" });
        if (error) throw error;
        return json({ ok: true });
      }
      case "reset_password": {
        if (!rider.email) return json({ error: "This rider has no email. Set a new password for them instead." }, 400);
        await log(action, who);
        await sendPasswordReset(db, rider.email!);
        return json({ ok: true });
      }
      // For a rider who forgot it and has no email. The team tells them the new one. This also signs them out everywhere.
      case "new_password": {
        if (await isAdmin(rider.id)) return json({ error: "Admin accounts can only be changed in Supabase." }, 400);
        if (rider.email) return json({ error: "This rider has an email. Send them a reset link instead." }, 400);
        await log(action, who);
        const password = randomLetters(10).toLowerCase();
        const { error } = await db.auth.admin.updateUserById(rider.id, { password });
        if (error) throw error;
        return json({ password });
      }
      case "set_phone": {
        if (await isAdmin(rider.id)) return json({ error: "Admin accounts can only be changed in Supabase." }, 400);
        if (!rider.phone) return json({ error: "This rider signs in with an email." }, 400);
        if (typeof value !== "string" || !/^\+[1-9]\d{7,14}$/.test(value)) return json({ error: "Please check the mobile number." }, 400);
        const { data: taken, error: takenError } = await db.rpc("phone_taken", { p_phone: value.slice(1), p_user_id: rider.id });
        if (takenError) throw takenError;
        if (taken) return json({ error: "Another account already uses that number. Open that account first." }, 400);
        await log(action, who, value);
        const { error } = await db.auth.admin.updateUserById(rider.id, { phone: value, phone_confirm: true });
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      case "set_email":
      case "set_blocked": {
        if (await isAdmin(rider.id)) return json({ error: "Admin accounts can only be changed in Supabase." }, 400);
        if (action === "set_email" ? typeof value !== "string" || !value.includes("@") : typeof value !== "boolean") {
          return json({ error: "bad_request" }, 400);
        }
        await log(action, who, value);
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
