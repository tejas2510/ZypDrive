import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Progress } from "@/lib/riderSteps";
import { toast } from "@/hooks/use-toast";
import HowToPay, { type PayDetails } from "@/components/HowToPay";
import PayOnline from "@/components/PayOnline";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupees } from "@/lib/payments";

const COUPON_PROBLEM: Record<string, string> = {
  invalid: "That code doesn't work. Please check it and try again.",
  used_up: "That code has already been used.",
  used_by_you: "You have already used this code.",
};

function Row({ label, note, amount }: { label: string; note?: string; amount: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt>
        {label}
        {note && <span className="block text-sm text-muted-foreground">{note}</span>}
      </dt>
      <dd className="whitespace-nowrap tabular-nums">{amount}</dd>
    </div>
  );
}

/** What the rider pays, how to pay it, and where they add a promo code. */
export default function PayCard({ progress: p, onChange }: { progress: Progress; onChange: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // undefined while loading, null when the team has not filled them in.
  const [details, setDetails] = useState<PayDetails | null>();
  const due = (p.first_due ?? 0) - p.paid_total;
  const discount = (p.monthly_price ?? 0) - (p.first_month ?? 0);

  useEffect(() => {
    supabase.rpc("payment_details").then(({ data, error: failed }) => {
      if (failed) console.error("payment details failed to load", failed);
      setDetails(data?.[0] ?? null);
    });
  }, [p]);

  async function addCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.rpc("use_coupon", { p_code: code });
    setBusy(false);
    if (error || data !== "ok") {
      setProblem(COUPON_PROBLEM[data ?? ""] ?? "Something went wrong. Please try again in a minute.");
      return;
    }
    setProblem(null);
    setCode("");
    toast({ title: "Code added" });
    onChange();
  }

  async function removeCode() {
    setBusy(true);
    const { data, error } = await supabase.rpc("remove_my_coupon");
    setBusy(false);
    if (error || !data) return setProblem("Something went wrong. Please try again in a minute.");
    setProblem(null);
    toast({ title: "Code removed" });
    onChange();
  }

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-5">
      <h2 className="font-heading text-xl">Payment</h2>
      {p.first_due !== null && (
        <div className="space-y-3">
          <dl className="space-y-2">
            <Row label="First month's rent" amount={rupees(p.monthly_price)} />
            {discount > 0 && <Row label={t("Promo code {code}", { code: p.coupon_code! })} amount={`− ${rupees(discount)}`} />}
            {/* Half goes to the state and half to the centre, because riders and scooters are all in Karnataka. */}
            {(p.first_gst ?? 0) > 0 && ["CGST", "SGST"].map((tax) => (
              <Row key={tax} label={t("{tax} ({rate}%) on rent", { tax, rate: p.gst_rate / 2 })} amount={rupees((p.first_gst ?? 0) / 2)} />
            ))}
            <Row label="Onboarding fee" note={p.gst_rate ? "One time, GST included. Not refundable." : "One time. Not refundable."} amount={rupees((p.fee ?? 0) + (p.fee_off ?? 0))} />
            {!!p.fee_off && <Row label={t("Promo code {code} on the fee", { code: p.coupon_code! })} amount={`− ${rupees(p.fee_off)}`} />}
            {!!p.bill_off && <Row label={t("Promo code {code} on the final bill", { code: p.coupon_code! })} note={p.gst_rate ? "GST included" : undefined} amount={`− ${rupees(p.bill_off)}`} />}
            {p.paid_total > 0 && <Row label="Already paid" amount={`− ${rupees(p.paid_total)}`} />}
            <div className="flex items-baseline justify-between gap-4 border-t pt-3">
              <dt className="text-lg font-semibold">Total to pay</dt>
              <dd className="text-2xl font-semibold tabular-nums">{rupees(due)}</dd>
            </div>
          </dl>
          <p className="rounded-md bg-muted p-3 text-sm">
            From the second month: <span className="font-semibold">{rupees((p.later_months ?? 0) + (p.later_gst ?? 0))}</span> a month
            {(p.later_gst ?? 0) > 0 && ` (${t("{rent} rent", { rent: rupees(p.later_months) })} + ${rupees((p.later_gst ?? 0) / 2)} CGST + ${rupees((p.later_gst ?? 0) / 2)} SGST)`}.
          </p>
        </div>
      )}
      <details open={!!p.coupon_code || undefined}>
        <summary className="cursor-pointer text-sm font-medium text-primary">Have a promo code?</summary>
        <form className="mt-3 space-y-2" onSubmit={addCode}>
          <Label htmlFor="coupon">{p.coupon_code ? "Use a different code" : "Have a promo code?"}</Label>
          <div className="flex max-w-sm gap-2">
            <Input
              id="coupon"
              required
              maxLength={30}
              autoCapitalize="characters"
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            <Button type="submit" variant="outline" disabled={busy}>{busy ? "Adding…" : "Add"}</Button>
          </div>
          {p.coupon_code && (
            <p className="text-sm text-muted-foreground">
              {t("{code} is added.", { code: p.coupon_code })}{" "}
              {p.paid_total === 0 && (
                <button type="button" className="font-medium text-primary hover:underline" disabled={busy} onClick={() => void removeCode()}>Remove</button>
              )}
            </p>
          )}
          {problem && <p role="alert" className="text-sm rounded-md bg-destructive/10 p-3">{problem}</p>}
        </form>
      </details>
      {p.claim_problem && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm">
          <span className="font-semibold">We couldn't find your payment: </span>{p.claim_problem}
        </p>
      )}
      {p.payment_blocked ? <p>Payment is on hold. Please contact us.</p> : details !== undefined && (
        <PayOnline amount={due} onPaid={onChange}>
          {details ? <HowToPay details={details} amount={due} onSent={onChange} /> : (
            <p className="rounded-md bg-primary/10 p-3 font-medium">Nothing to do now. Our team will call you to take the payment.</p>
          )}
        </PayOnline>
      )}
      <p className="text-sm text-muted-foreground">
        If we can't approve you, you get everything back. If you return the scooter undamaged within 7 days, you get your rent back, but not the onboarding fee.
      </p>
    </Card>
  );
}
