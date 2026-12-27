import { useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "@/hooks/use-toast";
import { KYC_FAILED, KYC_LOCKED } from "@/components/KycStatusPill";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupees } from "@/lib/payments";
import { cn } from "@/lib/utils";

export type Progress = Database["public"]["Functions"]["my_progress"]["Returns"][number];

const COUPON_PROBLEM: Record<string, string> = {
  invalid: "That code doesn't work. Please check it and try again.",
  used_up: "That code has already been used.",
  wrong_plan: "That code is for a different plan. Choose your plan first, then add the code.",
};

function steps(p: Progress): { title: string; note: string; done: boolean; action?: { to: string; label: string } }[] {
  const kyc = p.kyc_status ?? "Not Started";
  const documentsIn = ["pending", "approved"].includes(p.documents_status);
  const emailIn = ["pending", "approved"].includes(p.work_email_status ?? "");
  return [
    {
      title: "ID check",
      done: kyc === "Approved",
      note:
        kyc === "Approved" ? "Done." : kyc === "In Review" ? "We're looking at it. We'll email you the result." : "Your driving licence, Aadhaar and a selfie. About 3 minutes.",
      action: KYC_LOCKED.includes(kyc) ? undefined : { to: "/kyc", label: KYC_FAILED.includes(kyc) ? "Try again" : "Start ID check" },
    },
    {
      title: "Your details and documents",
      done: documentsIn,
      note: documentsIn ? "Done." : p.documents_status === "rejected" ? "One needs uploading again. See the reason below." : "Fill in the form below.",
    },
    ...(p.plan === "gig"
      ? []
      : [{ title: "Work email", done: emailIn, note: emailIn ? "Done." : "Corporate plan only. Confirm it below." }]),
    {
      title: "Payment",
      done: p.first_paid,
      // The team contacts riders about payment until online payment is built.
      note: p.first_paid
        ? "Received. Thank you."
        : p.can_pay
        ? "You're ready to pay. Our team will contact you about payment."
        : p.payment_blocked
          ? "Payment is on hold. Please contact us."
          : "Opens as soon as the steps above are done. We check your details after you pay, and refund you in full if we can't approve you.",
    },
    {
      title: "Our check and scooter handover",
      done: p.decision === "approved",
      note: p.decision === "approved" ? "You're approved. We'll contact you to arrange the handover." : "We check your details, then hand over your scooter.",
    },
  ];
}

export default function ProgressCard({ progress: p, onChange }: { progress: Progress; onChange: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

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

  if (p.decision === "rejected") {
    return (
      <Card className="mt-6 p-5 md:p-6 space-y-3">
        <h2 className="font-heading text-xl">We couldn't approve your application</h2>
        {p.decision_reason && <p className="text-sm"><span className="font-semibold">Reason: </span>{p.decision_reason}</p>}
        <p className="text-sm text-muted-foreground">
          If you have already paid, we will refund you in full. Questions? Email{" "}
          <a className="text-primary hover:underline" href="mailto:contact@zypdrive.com">contact@zypdrive.com</a>.
        </p>
      </Card>
    );
  }

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-6">
      <h2 className="font-heading text-xl">Getting your scooter</h2>
      <ol className="space-y-4">
        {steps(p).map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                s.done ? "bg-success/15 text-success" : "bg-muted text-muted-foreground",
              )}
            >
              {s.done ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}
            </span>
            <div className="space-y-2">
              <div>
                <div className="font-medium">{s.title}</div>
                <p className="text-sm text-muted-foreground">{s.note}</p>
              </div>
              {s.action && (
                <Button asChild variant="hero" size="sm"><Link to={s.action.to}>{s.action.label}</Link></Button>
              )}
            </div>
          </li>
        ))}
      </ol>

      <div className="space-y-4 border-t pt-5">
        {p.monthly_price !== null && p.first_month !== null && p.later_months !== null && (
          <div>
            <div className="text-sm text-muted-foreground">Your price</div>
            <div className="font-medium">
              {p.first_month < p.monthly_price && <s className="mr-2 font-normal text-muted-foreground">{rupees(p.monthly_price)}</s>}
              {p.first_month === p.later_months
                ? `${rupees(p.first_month)} a month`
                : `${rupees(p.first_month)} for the first month, then ${rupees(p.later_months)} a month`}
            </div>
            <p className="text-sm text-muted-foreground">
              Plus a {rupees(p.deposit ?? 0)} refundable deposit. Return the scooter within 7 days for a full refund, less any damage.
            </p>
          </div>
        )}
        <form className="space-y-2" onSubmit={addCode}>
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
      </div>
    </Card>
  );
}
