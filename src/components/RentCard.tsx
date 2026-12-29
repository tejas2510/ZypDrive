import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import HowToPay, { type PayDetails } from "@/components/HowToPay";
import PayOnline from "@/components/PayOnline";
import { Card } from "@/components/ui/card";
import { day, dueText, rupees } from "@/lib/payments";
import type { Progress } from "@/lib/riderSteps";
import { cn } from "@/lib/utils";

/** From this many days before the due date, the rider can pay here. */
const OPENS = 7;

/** Monthly rent: when it is due, and how to pay it. */
export default function RentCard({ progress: p, onChange }: { progress: Progress; onChange: () => void }) {
  // undefined while loading, null when the team has not filled them in.
  const [details, setDetails] = useState<PayDetails | null>();
  const late = p.days_late ?? 0;
  const open = !!p.rent_due && late >= -OPENS;

  useEffect(() => {
    if (!open) return;
    supabase.rpc("payment_details").then(({ data, error }) => {
      if (error) console.error("payment details failed to load", error);
      setDetails(data?.[0] ?? null);
    });
  }, [open, p]);

  if (!p.rent_due || !p.next_due) return null;

  if (p.payment_claimed) {
    return (
      <Card className="mt-6 p-5 md:p-6 space-y-3">
        <h2 className="font-heading text-xl">We're checking your rent payment</h2>
        <p className="text-muted-foreground">Nothing to do now. We'll email you a receipt.</p>
      </Card>
    );
  }

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-5">
      <h2 className="font-heading text-xl">{late > 0 ? "Your rent is late" : open ? "Pay your rent" : "Next rent"}</h2>
      <div className={cn("flex items-baseline justify-between gap-4 rounded-md p-3", late > 0 ? "bg-destructive/10" : "bg-muted")}>
        <div>
          <div className="font-medium">{day(p.next_due)}</div>
          <div className={cn("text-sm", late > 0 ? "font-medium text-destructive" : "text-muted-foreground")}>{dueText(late)}</div>
        </div>
        <div className="text-2xl font-semibold tabular-nums">{rupees(p.rent_due)}</div>
      </div>
      {p.claim_problem && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm">
          <span className="font-semibold">We couldn't find your payment: </span>{p.claim_problem}
        </p>
      )}
      {!open ? (
        <p className="text-sm text-muted-foreground">{t("Nothing to do now. You can pay here from {n} days before, and we'll remind you by email.", { n: OPENS })}</p>
      ) : p.payment_blocked ? (
        <p>Payment is on hold. Please contact us.</p>
      ) : details !== undefined && (
        <PayOnline amount={p.rent_due} onPaid={onChange}>
          {details ? <HowToPay details={details} amount={p.rent_due} onSent={onChange} /> : (
            <p className="rounded-md bg-primary/10 p-3 font-medium">Our team will call you to take the payment.</p>
          )}
        </PayOnline>
      )}
    </Card>
  );
}
