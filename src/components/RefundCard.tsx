import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { day, rupees, type Payment } from "@/lib/payments";
import { cn } from "@/lib/utils";

/** A refund on its way. `by` is the latest day it should arrive. */
export type Started = { amount: number; on: string; by: string | null };

function Stage({ done, title, children }: { done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", done ? "bg-primary text-primary-foreground" : "border-2 border-dashed border-muted-foreground/40")}>
        {done && <Check className="h-4 w-4" />}
      </span>
      <div>
        <div className={cn("font-medium", !done && "text-muted-foreground")}>{title}</div>
        <div className="text-sm text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

/** A refund that has started, or, without `started`, one that is complete. `onAgain` is missing when they may not subscribe again. */
export default function RefundCard({ amount, started, onAgain }: { amount: number; started?: Started; onAgain?: () => Promise<void> }) {
  const [refund, setRefund] = useState<Payment>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (started) return;
    supabase.rpc("my_payments").then(({ data, error }) => {
      if (error) console.error("refund failed to load", error);
      else setRefund(data.filter((p) => p.is_refund).at(-1));
    });
  }, [started]);

  async function again() {
    setBusy(true);
    const { data, error } = await supabase.rpc("subscribe_again");
    if (error || !data) toast({ title: "Something went wrong. Please try again in a minute.", variant: "destructive" });
    else await onAgain?.();
    setBusy(false);
  }

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-5">
      <h2 className="font-heading text-xl">
        {started ? t("Your refund of {amount} has started", { amount: rupees(amount) }) : t("We refunded you {amount}", { amount: rupees(amount) })}
      </h2>
      {started && (
        <ol className="space-y-4">
          <Stage done title="Refund started">{day(started.on)}</Stage>
          <Stage done={false} title="Refund complete">
            {started.by ? t("In your account by {date}", { date: day(started.by) }) : "It goes back to the account you paid from."}
          </Stage>
        </ol>
      )}
      {refund && (
        <ol className="space-y-4">
          <Stage done title="Refund complete">{day(refund.paid_on)}</Stage>
        </ol>
      )}
      {refund?.reference && refund.method !== "cash" && (
        <p className="break-words rounded-md bg-muted p-3 text-sm">
          {t("Not in your account yet? Give your bank this number: {number}", { number: refund.reference })}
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
