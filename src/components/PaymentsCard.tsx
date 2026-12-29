import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { day, METHODS, PURPOSES, rupees, type Payment } from "@/lib/payments";

/** A rider's own payments. Shows nothing until there is one. A new `version` loads them again. */
export default function PaymentsCard({ version }: { version: string }) {
  const [payments, setPayments] = useState<Payment[]>([]);

  useEffect(() => {
    supabase.rpc("my_payments").then(({ data, error }) => {
      if (error) console.error("payments failed to load", error);
      else setPayments(data);
    });
  }, [version]);

  if (payments.length === 0) return null;

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-4">
      <h2 className="font-heading text-xl">Your payments</h2>
      <ul className="space-y-3">
        {payments.map((p) => (
          <li key={p.id}>
            <div className="font-medium">{t(p.is_refund ? "We refunded you {amount}" : "{amount} received", { amount: rupees(p.amount) })}</div>
            <div className="break-all text-sm text-muted-foreground">
              {[t(PURPOSES[p.purpose]), t(METHODS[p.method]), p.reference, day(p.paid_on)].filter(Boolean).join(" · ")}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
