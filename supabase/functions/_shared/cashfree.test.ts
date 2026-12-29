// Run with: deno test --allow-env supabase/functions/_shared/cashfree.test.ts
import { cashfreeMode, readAttempts, signedByCashfree } from "./cashfree.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};

Deno.test("accepts only what Cashfree signed", async () => {
  const raw = '{"data":{"order":{"order_id":"zyp_1","order_amount":170.00}}}';
  // printf '%s' "1746427759733$raw" | openssl dgst -sha256 -hmac secret -binary | base64
  const good = "6986HwKNrMqZnYMIkFXZsSOAwVDZnfJAEwWMt00vLXA=";
  same(await signedByCashfree(raw, "1746427759733", good, "secret"), true);
  same(await signedByCashfree(raw.replace("170.00", "170"), "1746427759733", good, "secret"), false);
  same(await signedByCashfree(raw, "1746427759734", good, "secret"), false);
  same(await signedByCashfree(raw, "1746427759733", good, "other"), false);
  same(await signedByCashfree(raw, "1746427759733", "not base64!", "secret"), false);
  same(await signedByCashfree(raw, "1746427759733", "", "secret"), false);
  same(await signedByCashfree(raw, "1746427759733", good, ""), false);
});

const full = { order_amount: 6800, order_currency: "INR", payment_amount: 6800, payment_currency: "INR" };

Deno.test("reads the attempts on an order", () => {
  const at = "2026-12-28T23:50:00+05:30";
  same(readAttempts([], 6800), { result: "unpaid" });
  same(readAttempts([{ cf_payment_id: "1", payment_status: "FAILED" }, { cf_payment_id: "2", payment_status: "USER_DROPPED" }], 6800), { result: "unpaid" });
  same(readAttempts([{ cf_payment_id: "1", payment_status: "FAILED" }, { cf_payment_id: "2", payment_status: "PENDING" }], 6800), { result: "pending" });
  same(
    readAttempts([{ cf_payment_id: "1", payment_status: "FAILED" }, { ...full, cf_payment_id: 2, payment_status: "SUCCESS", payment_group: "upi_credit_card", payment_completion_time: at }], 6800),
    { result: "paid", paid: { method: "upi", reference: "2", paid_on: "2026-12-28" } },
  );
  same(readAttempts([{ ...full, cf_payment_id: "3", payment_status: "SUCCESS", payment_group: "credit_card", payment_time: at }], 6800).paid?.method, "online");
});

Deno.test("counts a payment only when it covers the order", () => {
  const read = (changes: object) => readAttempts([{ ...full, ...changes, cf_payment_id: "1", payment_status: "SUCCESS" }], 6800);
  const wrong = [{ order_amount: 1, payment_amount: 1 }, { order_amount: 1 }, { payment_amount: 1 }, { order_currency: "USD" }, { order_amount: undefined }, { payment_amount: undefined }];
  for (const changes of wrong) {
    const { result, paid, wrong: found } = read(changes);
    same([result, paid === undefined, found?.cf_payment_id], ["pending", true, "1"]);
  }
  // A service fee, an offer and a foreign card.
  for (const changes of [{}, { payment_amount: 6900 }, { payment_amount: 6700, payment_offers: [{}] }, { payment_amount: 80.5, payment_currency: "USD" }]) {
    same([read(changes).result, read(changes).wrong], ["paid", undefined]);
  }
});

Deno.test("is off without keys", () => same(cashfreeMode, "off"));
