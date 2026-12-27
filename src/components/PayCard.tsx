import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Progress } from "@/lib/riderSteps";
import { toast } from "@/hooks/use-toast";
import HowToPay, { type PayDetails } from "@/components/HowToPay";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupees } from "@/lib/payments";

const COUPON_PROBLEM: Record<string, string> = {
  invalid: "That code doesn't work. Please check it and try again.",
  used_up: "That code has already been used.",
  wrong_plan: "That code is for a different plan. Choose your plan first, then add the code.",
};

/** What the rider pays, how to pay it, and where they add a promo code. */
export default function PayCard({ progress: p, onChange }: { progress: Progress; onChange: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // undefined while loading, null when the team has not filled them in.
  const [details, setDetails] = useState<PayDetails | null>();
  const due = (p.first_month ?? 0) + (p.deposit ?? 0) - p.paid_total;

  useEffect(() => {
    supabase.rpc("payment_details").then(({ data, error: failed }) => {
      if (failed) console.error("payment details failed to load", failed);
      setDetails(data?.[0] ?? null);
    });
  }, []);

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

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-5">
      <h2 className="font-heading text-xl">Payment</h2>
      {p.monthly_price !== null && p.first_month !== null && p.later_months !== null && (
        <div className="space-y-1">
          <div className="text-3xl font-semibold">{rupees(due)}</div>
          <p className="text-sm text-muted-foreground">
            First month{" "}
            {p.first_month < p.monthly_price && <><s>{rupees(p.monthly_price)}</s>{" "}</>}
            {rupees(p.first_month)} + deposit {rupees(p.deposit)}, which you get back when you return the scooter undamaged
            {p.paid_total > 0 && `, less ${rupees(p.paid_total)} already paid`}.
          </p>
          <p className="text-sm text-muted-foreground">After that, {rupees(p.later_months)} a month.</p>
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
              {p.monthly_price !== null && p.first_month === p.monthly_price
                ? `${p.coupon_code} doesn't apply to this plan.`
                : `${p.coupon_code} is added.`}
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
      {p.payment_blocked ? <p>Payment is on hold. Please contact us.</p> : details === null ? (
        <p>Our team will contact you about payment.</p>
      ) : details && <HowToPay details={details} amount={due} onSent={onChange} />}
      <p className="text-sm text-muted-foreground">
        Full refund if we can't approve you, or if you return the scooter undamaged within 7 days.
      </p>
    </Card>
  );
}
