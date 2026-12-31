import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { cashfree, cashfreeMode, openOrders, settleOrder, settleRefunds } from "../_shared/cashfree.ts";
import { SITE } from "../_shared/email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// A rider paying online. Actions: ready (can they?), start (make an order), check (they are back from Cashfree's page),
// refunds (they opened their profile: record finished refunds, and tell them about started ones).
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

    let ready = cashfreeMode === "live";
    if (cashfreeMode === "test") {
      const { data, error } = await db.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      ready = !!data;
    }
    if (body.action === "ready") return json({ ready });
    if (!ready) return json({ error: "not_ready" }, 400);

    if (body.action === "check") {
      const { data: own, error } = await db
        .from("cashfree_orders")
        .select("order_id, amount, purpose")
        .eq("order_id", String(body.order_id ?? ""))
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      return json(own ? { result: await settleOrder(db, own.order_id), amount: own.amount, purpose: own.purpose } : { result: "unpaid" });
    }

    if (body.action === "refunds") {
      const { data: orders, error } = await db
        .from("cashfree_orders")
        .select("order_id")
        .eq("user_id", user.id)
        .gt("paid_at", new Date(Date.now() - 90 * 86_400_000).toISOString())
        .order("paid_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      const found = await Promise.all(orders.map((o) => settleRefunds(db, o.order_id)));
      return json({ recorded: found.some((f) => f.recorded), started: found.flatMap((f) => f.started) });
    }

    if (body.action === "start") {
      // They may have paid already. Never let them pay twice.
      const open = await openOrders(db, user.id);
      const results = await Promise.all(open.map((o) => settleOrder(db, o.order_id)));
      if (results.includes("paid")) return json({ result: "paid" });

      const { data: dues, error } = await db.rpc("rider_due", { p_user_id: user.id });
      if (error) throw error;
      const due = dues[0];
      if (!due) return json({ result: "nothing_due" });

      const mode = cashfreeMode === "live" ? "production" : "sandbox";
      const same = open.find((o) => o.amount === due.amount);
      if (same) {
        const order = await cashfree(`/orders/${same.order_id}`);
        // Also when they backed out of their UPI app and that try still shows as pending. One order takes only one payment.
        if (order?.order_status === "ACTIVE") return json({ result: "ok", session: order.payment_session_id, mode });
      }
      // A bank is still working on an order that has closed. A second order could take the money twice.
      if (results.includes("pending")) return json({ result: "pending" });

      const { data: details, error: detailsError } = await db.from("rider_details").select("phone").eq("user_id", user.id).single();
      if (detailsError) throw detailsError;
      const orderId = `zyp_${crypto.randomUUID().replaceAll("-", "")}`;
      // Saved first, so a paid order can never be one we do not know.
      const { error: saveError } = await db
        .from("cashfree_orders")
        .insert({ order_id: orderId, user_id: user.id, amount: due.amount, purpose: due.purpose, is_test: cashfreeMode === "test" });
      if (saveError) throw saveError;
      const order = await cashfree("/orders", {
        order_id: orderId,
        order_amount: due.amount,
        order_currency: "INR",
        customer_details: {
          customer_id: user.id.replaceAll("-", ""),
          customer_email: user.email || undefined,
          customer_phone: details.phone.replace(/\D/g, "").slice(-10),
        },
        order_meta: {
          return_url: `${SITE}/profile?order_id=${orderId}`,
          notify_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/cashfree-webhook`,
        },
        // Short, because the amount can change, for example with a promo code.
        order_expiry_time: new Date(Date.now() + 30 * 60_000).toISOString(),
        order_note: due.purpose === "first" ? "First month and onboarding fee" : "Monthly rent",
      });
      return json({ result: "ok", session: order.payment_session_id, mode });
    }

    return json({ error: "bad_request" }, 400);
  } catch (e) {
    console.error("cashfree error", e);
    return json({ error: "unexpected_error" }, 500);
  }
});
