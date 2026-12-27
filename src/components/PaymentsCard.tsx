import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { day, METHODS, PURPOSES, rupees, type Payment } from "@/lib/payments";

/** A rider's own payments. Shows nothing until there is one. */
export default function PaymentsCard() {
  const [payments, setPayments] = useState<Payment[]>([]);

  useEffect(() => {
    supabase.rpc("my_payments").then(({ data, error }) => {
      if (error) console.error("payments failed to load", error);
      else setPayments(data);
    });
  }, []);

  if (payments.length === 0) return null;

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-4">
      <h2 className="font-heading text-xl">Your payments</h2>
      <ul className="space-y-3">
        {payments.map((p) => (
          <li key={p.id}>
            <div className="font-medium">{p.is_refund ? `We refunded you ${rupees(p.amount)}` : `${rupees(p.amount)} received`}</div>
            <div className="break-all text-sm text-muted-foreground">
              {[PURPOSES[p.purpose], METHODS[p.method], p.reference, day(p.paid_on)].filter(Boolean).join(" · ")}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
