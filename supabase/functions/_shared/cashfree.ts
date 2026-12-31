import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { loginName, paidOnlineEmail, receipt, sendEmail, SITE, TEAM_EMAIL, wrongAmountEmail } from "./email.ts";
import { type InvoiceFile, issueInvoice } from "./invoice.ts";

const ID = Deno.env.get("CASHFREE_CLIENT_ID") ?? "";
const SECRET = Deno.env.get("CASHFREE_CLIENT_SECRET") ?? "";

/** "off" without keys. With test keys anyone could "pay" with pretend money, so only our own team may use them. */
export const cashfreeMode: "off" | "test" | "live" = !ID || !SECRET ? "off" : Deno.env.get("CASHFREE_MODE") === "live" ? "live" : "test";

/** Returns null when Cashfree does not know the order. */
export async function cashfree(path: string, body?: unknown) {
  const res = await fetch(`https://${cashfreeMode === "live" ? "api" : "sandbox"}.cashfree.com/pg${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-client-id": ID, "x-client-secret": SECRET, "x-api-version": "2026-01-01", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`cashfree ${path} ${res.status}: ${await res.text()}`);
  return await res.json();
}

/** Cashfree signs the timestamp and the body exactly as sent, with our secret key. */
export async function signedByCashfree(raw: string, timestamp: string, signature: string, secret = SECRET): Promise<boolean> {
  if (!secret) return false;
  let sent: Uint8Array<ArrayBuffer>;
  try {
    sent = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", text.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", key, sent, text.encode(timestamp + raw));
}

const dayInIndia = (at?: string | null) => (at ? new Date(at) : new Date()).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

type Attempt = {
  cf_payment_id: string | number;
  payment_status: string;
  payment_group?: string;
  payment_time?: string;
  payment_completion_time?: string;
  order_amount?: number;
  order_currency?: string;
  payment_amount?: number;
  payment_currency?: string;
  payment_offers?: unknown[] | null;
};
export type OrderResult = "paid" | "pending" | "unpaid";

/** The paid amount may honestly differ from the order: a service fee adds to it, an offer lowers it, and a foreign card has its own currency. */
const coversOrder = (a: Attempt, amount: number) =>
  a.order_currency === "INR" && a.order_amount === amount &&
  (a.payment_currency !== "INR" || (a.payment_amount ?? 0) >= amount || !!a.payment_offers?.length);

/** What the attempts on one order of `amount` rupees add up to. `wrong` is a finished payment that does not cover it: never count that one. */
export function readAttempts(attempts: Attempt[], amount: number): { result: OrderResult; paid?: { method: string; reference: string; paid_on: string }; wrong?: Attempt } {
  const done = attempts.filter((a) => a.payment_status === "SUCCESS");
  const paid = done.find((a) => coversOrder(a, amount));
  // Pending, so the rider is not asked to pay again while the team looks.
  if (!paid && done.length) return { result: "pending", wrong: done[0] };
  if (!paid) return { result: attempts.some((a) => a.payment_status === "PENDING") ? "pending" : "unpaid" };
  const at = paid.payment_completion_time ?? paid.payment_time;
  return {
    result: "paid",
    paid: {
      method: paid.payment_group?.startsWith("upi") ? "upi" : "online",
      reference: String(paid.cf_payment_id),
      paid_on: dayInIndia(at),
    },
  };
}

/** Tells the team, once for each order, that Cashfree took a different amount than we asked for. */
async function reportWrongAmount(db: SupabaseClient, orderId: string, userId: string, amount: number, wrong: Attempt) {
  console.error("wrong amount paid", orderId, amount, wrong);
  // The same mark as the "didn't finish paying" email, because an order never needs both.
  const { data: first, error } = await db.from("cashfree_orders").update({ help_sent_at: new Date().toISOString() }).eq("order_id", orderId).is("help_sent_at", null).select("order_id");
  if (error) throw error;
  if (!first.length) return;
  try {
    const { data: found, error: userError } = await db.auth.admin.getUserById(userId);
    if (userError) throw userError;
    const mail = wrongAmountEmail(loginName(found.user!), amount, `${wrong.payment_amount} ${wrong.payment_currency}`, orderId, String(wrong.cf_payment_id));
    await sendEmail(TEAM_EMAIL, mail.subject, mail.text, mail.html);
  } catch (e) {
    // Taken back, so the next check tries again.
    await db.from("cashfree_orders").update({ help_sent_at: null }).eq("order_id", orderId);
    throw e;
  }
}

/**
 * Asks Cashfree about one of our orders. If it is paid, records it and emails the receipt and invoice.
 * Safe to call any number of times: the database takes each order once.
 */
export async function settleOrder(db: SupabaseClient, orderId: string): Promise<OrderResult> {
  const { data: order, error } = await db.from("cashfree_orders").select("user_id, amount, is_test, paid_at").eq("order_id", orderId).single();
  if (error) throw error;
  if (order.paid_at) return "paid";
  // Test orders do not exist on the live account, and the other way round.
  if (order.is_test !== (cashfreeMode === "test")) return "unpaid";

  const { result, paid, wrong } = readAttempts((await cashfree(`/orders/${encodeURIComponent(orderId)}/payments`)) ?? [], order.amount);
  if (wrong) await reportWrongAmount(db, orderId, order.user_id, order.amount, wrong).catch((e) => console.error("wrong amount email failed", e));
  if (!paid) return result;
  const { data: id, error: saveError } = await db.rpc("record_cashfree_payment", {
    p_order_id: orderId,
    p_method: paid.method,
    p_reference: paid.reference,
    p_paid_on: paid.paid_on,
  });
  if (saveError) throw saveError;
  if (!id) return "paid";

  // The payment is saved. Nothing below may fail the request, or Cashfree would keep sending it.
  try {
    const [{ data: line, error: lineError }, { data: found, error: userError }] = await Promise.all([
      db.from("payments").select("amount, is_refund, purpose, method, reference, paid_on").eq("id", id).single(),
      db.auth.admin.getUserById(order.user_id),
    ]);
    if (lineError ?? userError) throw lineError ?? userError;
    const who = loginName(found.user!);
    // Invoice numbers must run without gaps, so pretend money never takes one.
    const file: InvoiceFile | null = order.is_test ? null : await issueInvoice(db, id).then((i) => i.file, (e) => {
      console.error("invoice failed", e);
      return null;
    });
    const mail = receipt(line, !!file);
    await sendEmail(found.user!.email, mail.subject, mail.text, mail.html, { file }).catch((e) => console.error("receipt email failed", e));
    if (line.purpose === "first") {
      await sendEmail(
        TEAM_EMAIL,
        `${who} paid ₹${line.amount.toLocaleString("en-IN")}. Please check them`,
        `${who} paid their first ₹${line.amount.toLocaleString("en-IN")} online. Check their details, then approve or reject them: ${SITE}/admin`,
        paidOnlineEmail(who, line),
      ).catch((e) => console.error("team payment email failed", e));
    }
  } catch (e) {
    console.error("after payment failed", e);
  }
  return result;
}

type Refund = { cf_refund_id: string | number; cf_payment_id: string | number; refund_amount: number; refund_status: string; refund_arn?: string | null; created_at?: string | null; processed_at?: string | null };
/** A refund Cashfree is still working on. */
export type StartedRefund = { amount: number; started_on: string; method: string };

/**
 * Records the refunds the team made for one of our orders in the Cashfree dashboard. We send no email about them: Cashfree
 * already emails the rider when a refund starts and when it is done.
 * Safe to call any number of times: the database takes each refund once. Also gives the ones that are not finished yet.
 */
export async function settleRefunds(db: SupabaseClient, orderId: string): Promise<{ recorded: boolean; started: StartedRefund[] }> {
  const found = { recorded: false, started: [] as StartedRefund[] };
  const { data: order, error } = await db.from("cashfree_orders").select("is_test").eq("order_id", orderId).single();
  if (error) throw error;
  if (order.is_test !== (cashfreeMode === "test")) return found;
  const refunds: Refund[] = (await cashfree(`/orders/${encodeURIComponent(orderId)}/refunds`)) ?? [];
  for (const r of refunds) {
    if (["PENDING", "ONHOLD"].includes(r.refund_status)) {
      // Only for a payment we counted. Cashfree sends a second payment of the same order back by itself.
      const { data: paid, error: paidError } = await db.from("payments").select("method").eq("reference", String(r.cf_payment_id)).is("removed_at", null).maybeSingle();
      if (paidError) throw paidError;
      if (paid) found.started.push({ amount: Math.round(r.refund_amount), started_on: dayInIndia(r.created_at), method: paid.method });
    }
    if (r.refund_status !== "SUCCESS") continue;
    const { data: id, error: saveError } = await db.rpc("record_cashfree_refund", {
      p_order_id: orderId,
      p_payment_reference: String(r.cf_payment_id),
      p_refund_id: String(r.cf_refund_id),
      p_amount: Math.round(r.refund_amount),
      p_reference: r.refund_arn || String(r.cf_refund_id),
      p_refunded_on: dayInIndia(r.processed_at),
    });
    if (saveError) throw saveError;
    if (id) found.recorded = true;
  }
  return found;
}

/** Paid orders of the last 30 days, to find refunds we were not told about. */
export async function refundableOrders(db: SupabaseClient): Promise<string[]> {
  // shortcut: the newest 100 orders, one request each. With more riders than that, rely on Cashfree's refund webhook.
  const { data, error } = await db
    .from("cashfree_orders")
    .select("order_id")
    .eq("is_test", cashfreeMode === "test")
    .gt("paid_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order("paid_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((o) => o.order_id);
}

/**
 * Orders from the last 3 days that we have not seen paid, for one rider or for everyone. Catches a payment when
 * Cashfree's message to us was lost.
 */
export async function openOrders(db: SupabaseClient, userId?: string): Promise<{ order_id: string; amount: number }[]> {
  let query = db
    .from("cashfree_orders")
    .select("order_id, amount")
    .is("paid_at", null)
    .eq("is_test", cashfreeMode === "test")
    .gt("created_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  if (userId) query = query.eq("user_id", userId);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
