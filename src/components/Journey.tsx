import { locale, t } from "@/i18n";
import { useEffect, useState } from "react";
import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import type { Started } from "@/components/RefundCard";
import { Scooter } from "@/components/Scooter";
import { Card } from "@/components/ui/card";
import { rupees, today } from "@/lib/payments";
import { KYC_FAILED } from "@/lib/riderStatus";
import { isRefunded, type Progress } from "@/lib/riderSteps";
import { cn } from "@/lib/utils";
import "./Journey.css";

type Dates = Partial<Database["public"]["Functions"]["my_journey"]["Returns"][number]>;
type Stop = { label: string; state: "done" | "now" | "next" | "bad" | "refund"; on?: string | null; /** What the card says while they are here, if not the label. */ title?: string };

/** Every step so far, the one they are at, and what comes next. */
function stops(p: Progress, d: Dates, started?: Started): Stop[] {
  const kyc = p.kyc_status ?? "Not Started";
  const verified = kyc === "Approved";
  const reviewing = kyc === "In Review";
  const handedIn = ["pending", "approved"].includes(p.documents_status);
  const begun: Stop | undefined = started && { label: t("{amount} refund started", { amount: rupees(started.amount) }), state: "refund", on: started.on };
  const refund: Stop = { label: t("{amount} refunded", { amount: rupees(p.refunded_total) }), state: "refund", on: d.refunded_on };
  const list: Stop[] = [
    { label: "Signed up", state: "done", on: d.signed_up_on },
    verified
      ? { label: "ID verified", state: "done", on: d.verified_on }
      : { label: "ID check", title: reviewing ? "We're checking your ID" : undefined, state: KYC_FAILED.includes(kyc) ? "bad" : "now" },
    handedIn
      ? { label: "Documents submitted", state: "done", on: d.documents_on }
      : { label: "Documents", title: "Add your documents", state: p.documents_status === "rejected" ? "bad" : verified || reviewing ? "now" : "next" },
    p.first_paid
      ? { label: d.paid_amount ? t("{amount} paid", { amount: rupees(d.paid_amount) }) : "Paid", state: "done", on: d.paid_on }
      : { label: "Payment", title: p.payment_claimed ? "We're checking your payment" : "Ready to pay", state: p.payment_claimed || p.can_pay ? "now" : "next" },
  ];

  // The road ends here, so steps they never reached are left out.
  if (p.decision === "rejected") {
    const end: Stop[] = [{ label: "Not approved", state: "bad", on: d.decided_on }];
    if (isRefunded(p)) end.push(refund);
    else if (begun) end.push(begun);
    else if (p.paid_total > 0) end.push({ label: "Refund", state: "next" });
    return [...list.filter((s) => s.state === "done"), ...end];
  }
  const approved = p.decision === "approved";
  if (isRefunded(p)) return [...list, ...(approved ? [{ label: "Approved", state: "done", on: d.decided_on } as Stop] : []), refund];

  // Everything is on its way back.
  if (begun && !p.started_on && started!.amount >= p.paid_total) return [...list.filter((s) => s.state === "done"), begun];

  if (p.refunded_total > 0 && !p.started_on) list.push(refund);
  list.push(
    approved ? { label: "Approved", state: "done", on: d.decided_on } : { label: "Approval", title: "Waiting for approval", state: p.first_paid ? "now" : "next" },
    p.started_on ? { label: "Scooter delivered", state: "done", on: p.started_on } : { label: "Scooter delivery", title: "Your scooter is next", state: approved ? "now" : "next" },
  );
  if (p.ended_on) list.push({ label: "Scooter returned", state: "done", on: p.ended_on });
  return list;
}

const PIECE = { done: "bg-white", now: "bg-[#ff7fb0]", next: "bg-white/20", bad: "bg-red-500", refund: "bg-red-500" };
const CALM = { done: "bg-primary", now: "bg-primary/40", next: "bg-muted-foreground/20", bad: "bg-red-600", refund: "bg-red-600" };
const TEXT = { done: "", now: "font-semibold", next: "text-muted-foreground", bad: "font-semibold text-red-700 dark:text-red-300", refund: "font-semibold text-red-700 dark:text-red-300" };

/** "28 Dec", with the year only when it is not this year. */
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(locale(), { day: "numeric", month: "short", ...(iso.slice(0, 4) !== today().slice(0, 4) && { year: "numeric" }) });

/** Where the rider is between signing up and their scooter. The road is the progress bar, and the scooter stands at their step. */
export default function Journey({ progress, started, className }: { progress: Progress; started?: Started; className?: string }) {
  const [dates, setDates] = useState<Dates>({});
  const rejected = progress.decision === "rejected";
  const refunded = isRefunded(progress);
  const refunding = !!started && !progress.started_on && started.amount >= progress.paid_total;

  useEffect(() => {
    supabase.rpc("my_journey").then(({ data, error }) => {
      // The steps still show without their dates.
      if (error) console.error("journey dates failed to load", error);
      else setDates(data[0] ?? {});
    });
  }, [progress]);

  const list = stops(progress, dates, started);
  // A part refund is only history. A rejection stays the headline, also after the refund.
  const open = list.findIndex((s) => s.state !== "done" && (s.state !== "refund" || refunded || refunding));
  const at = open < 0 ? list.length - 1 : open;
  const here = list[at];
  const next = list[at + 1];
  const last = list[at - 1];
  const red = here.state === "bad" || here.state === "refund";

  const under =
    here.state === "refund" ? here.on && t(refunding ? "Started on {date}" : "Completed on {date}", { date: shortDay(here.on) })
    : rejected ? here.on && t("Decided on {date}", { date: shortDay(here.on) })
    : here.state === "done" ? here.on && shortDay(here.on)
    : last?.on && t("{step} on {date}", { step: t(last.label), date: shortDay(last.on) });
  const ahead = refunding
    ? started.by && t("In your account by {date}", { date: shortDay(started.by) })
    : next && next.state !== "refund" && t("Next: {step}", { step: t(next.label) });
  const pieces = (colors: typeof PIECE) => list.map((s, i) => <span key={i} className={cn("h-[5px] flex-1 rounded-full", colors[s.state])} />);

  return (
    <Card className={cn("journey overflow-hidden", className)}>
      <div className="px-5 pb-3 pt-4 md:px-6">
        <h2 className={cn("font-heading text-xl font-semibold", red && "text-red-700 dark:text-red-300")}>{here.title ?? here.label}</h2>
        {under && <p className="mt-0.5 text-sm text-muted-foreground">{under}</p>}
      </div>
      {rejected ? <div aria-hidden className="flex gap-1.5 px-5 pt-1 md:px-6">{pieces(CALM)}</div> : (
        <div aria-hidden>
          <div className="journey-sky relative h-[3.75rem]">
            <svg viewBox="0 0 1200 160" preserveAspectRatio="none" className="absolute bottom-0 h-9 w-full">
              <path d="M0 160V80Q225 0 488 72T1200 32V160Z" className="journey-far" />
              <path d="M0 160V124Q300 56 638 112T1200 88V160Z" className="journey-near" />
            </svg>
            <div className="absolute -bottom-1.5 w-20 -translate-x-1/2" style={{ left: `calc(0.875rem + (100% - 1.75rem) * ${(at + 0.5) / list.length})` }}>
              <div className={here.state === "refund" ? "journey-back" : "journey-ride"}><div className={cn(here.state === "refund" && "-scale-x-100")}><Scooter /></div></div>
            </div>
          </div>
          <div className="journey-road flex h-5 items-center gap-1.5 px-3.5">{pieces(PIECE)}</div>
        </div>
      )}
      <details className="group/steps px-5 md:px-6">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm [&::-webkit-details-marker]:hidden">
          <span className="text-muted-foreground">{ahead}</span>
          <span className="shrink-0 font-medium text-primary group-open/steps:hidden">See all steps</span>
          <span className="hidden shrink-0 font-medium text-primary group-open/steps:inline">Hide steps</span>
        </summary>
        <ol className="divide-y border-t pb-2">
          {list.map((s, i) => (
            <li key={i} aria-current={s.state === "now" ? "step" : undefined} className="flex justify-between gap-4 py-2.5 text-sm">
              <span className={cn("min-w-0", TEXT[s.state])}>{s.label}</span>
              <span className="shrink-0 text-muted-foreground">{s.on ? shortDay(s.on) : s.state === "now" && "Now"}</span>
            </li>
          ))}
        </ol>
      </details>
    </Card>
  );
}
