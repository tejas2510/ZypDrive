import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { day, rupees } from "@/lib/payments";
import { KYC_FAILED } from "@/lib/riderStatus";
import { isRefunded, type Progress } from "@/lib/riderSteps";
import { cn } from "@/lib/utils";

type Dates = Partial<Database["public"]["Functions"]["my_journey"]["Returns"][number]>;
type Stop = { label: string; state: "done" | "now" | "next" | "bad" | "refund"; on?: string | null };

/** Every step so far, the one they are at, and what comes next. */
function stops(p: Progress, d: Dates): Stop[] {
  const kyc = p.kyc_status ?? "Not Started";
  const verified = kyc === "Approved";
  const handedIn = ["pending", "approved"].includes(p.documents_status);
  const refund: Stop = { label: t("{amount} refunded", { amount: rupees(p.refunded_total) }), state: "refund", on: d.refunded_on };
  const list: Stop[] = [
    { label: "Signed up", state: "done", on: d.signed_up_on },
    verified
      ? { label: "ID verified", state: "done", on: d.verified_on }
      : { label: kyc === "In Review" ? "We're checking your ID" : "ID check", state: KYC_FAILED.includes(kyc) ? "bad" : "now" },
    handedIn
      ? { label: "Documents submitted", state: "done", on: d.documents_on }
      : { label: "Documents", state: p.documents_status === "rejected" ? "bad" : verified || kyc === "In Review" ? "now" : "next" },
    p.first_paid
      ? { label: d.paid_amount ? t("{amount} paid", { amount: rupees(d.paid_amount) }) : "Paid", state: "done", on: d.paid_on }
      : { label: p.payment_claimed ? "We're checking your payment" : "Payment", state: p.payment_claimed || p.can_pay ? "now" : "next" },
  ];

  // The road ends here, so steps they never reached are left out.
  if (p.decision === "rejected") {
    const end: Stop[] = [{ label: "Not approved", state: "bad", on: d.decided_on }];
    if (isRefunded(p)) end.push(refund);
    else if (p.paid_total > 0) end.push({ label: "Refund", state: "now" });
    return [...list.filter((s) => s.state === "done"), ...end];
  }
  const approved = p.decision === "approved";
  if (isRefunded(p)) return [...list, ...(approved ? [{ label: "Approved", state: "done", on: d.decided_on } as Stop] : []), refund];

  if (p.refunded_total > 0 && !p.started_on) list.push(refund);
  list.push(
    approved ? { label: "Approved", state: "done", on: d.decided_on } : { label: "Approval", state: p.first_paid ? "now" : "next" },
    p.started_on ? { label: "Scooter delivered", state: "done", on: p.started_on } : { label: "Scooter delivery", state: approved ? "now" : "next" },
  );
  if (p.ended_on) list.push({ label: "Scooter returned", state: "done", on: p.ended_on });
  return list;
}

const DOT = {
  done: "bg-primary text-primary-foreground",
  now: "border-2 border-primary bg-card",
  next: "border-2 border-dashed border-muted-foreground/40 bg-card",
  bad: "bg-red-600 text-white",
  refund: "bg-red-600 text-white",
};
const LINE = { done: "bg-primary", now: "bg-primary", next: "bg-muted-foreground/25", bad: "bg-red-600", refund: "bg-red-600" };
const TEXT = { done: "", now: "font-semibold", next: "text-muted-foreground", bad: "font-semibold text-red-700 dark:text-red-300", refund: "font-semibold text-red-700 dark:text-red-300" };
const ICON = { done: Check, bad: X, refund: RotateCcw };

/** The rider's way from signing up to their scooter, like following a parcel. */
export default function Journey({ progress, className }: { progress: Progress; className?: string }) {
  const [dates, setDates] = useState<Dates>({});

  useEffect(() => {
    supabase.rpc("my_journey").then(({ data, error }) => {
      // The steps still show without their dates.
      if (error) console.error("journey dates failed to load", error);
      else setDates(data[0] ?? {});
    });
  }, [progress]);

  const list = stops(progress, dates);
  return (
    <Card className={cn("p-5 md:p-6", className)}>
      <h2 className="sr-only">Your journey</h2>
      <ol>
        {list.map((s, i) => {
          const Icon = s.state === "now" || s.state === "next" ? null : ICON[s.state];
          return (
            <li key={i} aria-current={s.state === "now" ? "step" : undefined} className={cn("relative flex gap-3", i < list.length - 1 && "pb-4")}>
              {/* Coloured by the step it leads to. */}
              {i < list.length - 1 && <span aria-hidden className={cn("absolute bottom-0 left-[11px] top-6 w-0.5", LINE[list[i + 1].state])} />}
              <span aria-hidden className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", DOT[s.state])}>
                {Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={3} /> : s.state === "now" && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
              </span>
              <span className={cn("min-w-0 flex-1", TEXT[s.state])}>{s.label}</span>
              {s.on && <span className="shrink-0 text-sm leading-6 text-muted-foreground">{day(s.on)}</span>}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
