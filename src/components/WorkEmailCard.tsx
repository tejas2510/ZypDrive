import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KycStatusPill } from "@/components/KycStatusPill";

type WorkEmail = { work_email: string; status: string; payment_enabled: boolean; reverify_by: string };

function pillStatus(w: WorkEmail) {
  if (w.status === "expired") return "Expired";
  if (w.status === "blocked") return "Declined";
  return w.payment_enabled ? "Approved" : "In Review";
}

const PROBLEM: Record<string, string> = {
  invalid_email: "Please check the email address and try again.",
  blocked: "Please use your company email. Personal addresses such as Gmail don't work here.",
  rate_limited: "Too many codes requested. Please wait a few minutes and try again.",
  wrong_code: "That code doesn't look right. Please check the email and retype it.",
  code_expired: "That code has expired. Please ask for a new one.",
  email_taken: "This work email is already linked to another Zypdrive account.",
};

export default function WorkEmailCard() {
  const [current, setCurrent] = useState<WorkEmail | null>();
  const [step, setStep] = useState<"status" | "email" | "code">("status");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_work_email");
    if (error) {
      console.error("work email status failed", error);
      return;
    }
    const row = data[0] ?? null;
    setCurrent(row);
    setStep(row && ["approved", "pending"].includes(row.status) ? "status" : "email");
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function call(body: { email: string } | { code: string }) {
    setBusy(true);
    setProblem(null);
    const { data, error } = await supabase.functions.invoke<{ result: string }>("work-email", { body });
    setBusy(false);
    if (error || !data) {
      setProblem("Something went wrong. Please try again in a minute.");
      return null;
    }
    setProblem(PROBLEM[data.result] ?? null);
    return data.result;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step === "email") {
      if ((await call({ email })) === "ok") {
        setCode("");
        setStep("code");
      }
    } else {
      const result = await call({ code });
      if (result === "approved" || result === "pending") await refresh();
    }
  }

  // Still loading, or the status could not be read.
  if (current === undefined) return null;

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <div className="text-sm text-muted-foreground">Work email (Corporate plan)</div>
          <div className="font-medium break-all">{current?.work_email ?? "Not confirmed"}</div>
        </div>
        {current && <KycStatusPill status={pillStatus(current)} />}
      </div>

      {step === "status" && current ? (
        <>
          <p className="text-sm text-muted-foreground">
            {current.payment_enabled
              ? "Our team has finished the final check, so you're clear to pay. "
              : "Your email is confirmed, so please carry on with the other steps. Payment opens after our team's final check. "}
            Confirm your work email again by{" "}
            {new Date(current.reverify_by).toLocaleDateString("en-IN", { dateStyle: "long" })}, and show your company ID
            when you collect the scooter.
          </p>
          <Button variant="outline" size="lg" onClick={() => setStep("email")}>
            Confirm again or change
          </Button>
        </>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          <p className="text-sm text-muted-foreground">
            {step === "code"
              ? `Enter the 6-digit code we emailed to ${email.trim()}. It works for 10 minutes.`
              : current?.status === "expired"
                ? "It has been 6 months. Please confirm your work email again to stay on the Corporate plan."
                : "On the Corporate plan? Confirm your company email. Gig Riders can skip this."}
          </p>
          {step === "code" ? (
            <div className="space-y-2">
              <Label htmlFor="work-code">Verification code</Label>
              <Input
                id="work-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                required
                pattern="[0-9]{6}"
                title="6 digits"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="work-email">Company email</Label>
              <Input
                id="work-email"
                type="email"
                placeholder="you@yourcompany.com"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          )}
          {problem && (
            <p role="alert" className="text-sm rounded-md bg-destructive/10 p-3">
              {problem}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-3">
            <Button type="submit" variant="hero" size="lg" disabled={busy}>
              {busy ? "Please wait…" : step === "code" ? "Confirm" : "Send code"}
            </Button>
            {step === "code" && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => {
                  setProblem(null);
                  setStep("email");
                }}
              >
                Change email or resend
              </Button>
            )}
          </div>
        </form>
      )}
    </Card>
  );
}
