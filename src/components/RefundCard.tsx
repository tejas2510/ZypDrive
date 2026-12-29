import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { Check, Landmark } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { arrivesBy, day, rupees, today, type Payment } from "@/lib/payments";

/** What a rider sees once everything they paid was sent back. `onAgain` is missing when they may not subscribe again. */
export default function RefundCard({ amount, onAgain }: { amount: number; onAgain?: () => Promise<void> }) {
  const [refund, setRefund] = useState<Payment>();
  const [busy, setBusy] = useState(false);
  const by = refund && arrivesBy(refund);

  useEffect(() => {
    supabase.rpc("my_payments").then(({ data, error }) => {
      if (error) console.error("refund failed to load", error);
      else setRefund(data.filter((p) => p.is_refund).at(-1));
    });
  }, []);

  async function again() {
    setBusy(true);
    const { data, error } = await supabase.rpc("subscribe_again");
    if (error || !data) toast({ title: "Something went wrong. Please try again in a minute.", variant: "destructive" });
    else await onAgain?.();
    setBusy(false);
  }

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-5">
      <h2 className="font-heading text-xl">{t("We refunded you {amount}", { amount: rupees(amount) })}</h2>
      {refund && (
        <ol className="space-y-4">
          <li className="flex gap-3">
            <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="h-4 w-4" /></span>
            <div>
              <div className="font-medium">Refund sent</div>
              <div className="text-sm text-muted-foreground">{day(refund.paid_on)}</div>
            </div>
          </li>
          {by && (
            <li className="flex gap-3">
              <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Landmark className="h-4 w-4" /></span>
              <div>
                <div className="font-medium">{by >= today() ? t("In your account by {date}", { date: day(by) }) : "It should be in your account now"}</div>
                <div className="text-sm text-muted-foreground">It goes back to the account you paid from.</div>
              </div>
            </li>
          )}
        </ol>
      )}
      {refund?.reference && by && (
        <p className="break-words rounded-md bg-muted p-3 text-sm">
          {t("Can't find it? Give your bank this number: {number}", { number: refund.reference })}
        </p>
      )}
      {onAgain && (
        <div className="space-y-3">
          <p className="text-muted-foreground">Nothing more to pay. Want a scooter after all? Your details are still saved.</p>
          <Button variant="hero" size="lg" className="w-full" disabled={busy} onClick={() => void again()}>{busy ? "Please wait…" : "Subscribe again"}</Button>
        </div>
      )}
    </Card>
  );
}
