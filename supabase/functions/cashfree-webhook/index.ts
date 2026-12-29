import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { settleOrder, settleRefunds, signedByCashfree } from "../_shared/cashfree.ts";

// Cashfree calls this when an order is paid. For refunds it does so only when this address is also added in its dashboard,
// with the Refund event. The message only says which order to look at: the answer always comes from asking Cashfree, so an
// old or repeated message can do no harm.
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const raw = await req.text();
  if (!(await signedByCashfree(raw, req.headers.get("x-webhook-timestamp") ?? "", req.headers.get("x-webhook-signature") ?? ""))) {
    return new Response("bad signature", { status: 401 });
  }

  try {
    const { data } = JSON.parse(raw);
    const refunded = data?.refund?.order_id;
    const orderId = refunded ?? data?.order?.order_id;
    // Payments made another way, for example a link from the Cashfree dashboard, are not ours to record.
    if (typeof orderId !== "string" || !orderId.startsWith("zyp_")) return new Response("ok");
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    await (refunded ? settleRefunds : settleOrder)(db, orderId);
    return new Response("ok");
  } catch (e) {
    // Not 200, so Cashfree sends it again.
    console.error("cashfree-webhook error", e);
    return new Response("failed", { status: 500 });
  }
});
