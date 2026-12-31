import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useLive } from "@/hooks/useLive";
import { useSession } from "@/hooks/useSession";
import Navbar from "@/components/landing/Navbar";
import Footer from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { KYC_FAILED } from "@/components/KycStatusPill";
import AccountSettings from "@/components/AccountSettings";
import DocumentsCard from "@/components/DocumentsCard";
import EmailBar from "@/components/EmailBar";
import HandoverCard from "@/components/HandoverCard";
import InvoicesCard from "@/components/InvoicesCard";
import Journey from "@/components/Journey";
import PaidCelebration from "@/components/PaidCelebration";
import PayCard from "@/components/PayCard";
import PaymentsCard from "@/components/PaymentsCard";
import RefundCard, { type Started } from "@/components/RefundCard";
import RentCard from "@/components/RentCard";
import RiderStatusPill from "@/components/RiderStatusPill";
import { currentStep, isRefunded, type Progress } from "@/lib/riderSteps";
import { arrivesBy, day } from "@/lib/payments";
import { prettyPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="mt-6 p-5 md:p-6 space-y-3">
      <h2 className="font-heading text-xl">{title}</h2>
      {children}
    </Card>
  );
}

/** A row that opens to show more. */
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group mt-3">
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg border bg-card px-5 py-4 font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown aria-hidden className="h-5 w-5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      {children}
    </details>
  );
}

/** Shows a rider one thing to do at a time. Everything already filled in stays behind "Your details". */
export default function Profile() {
  const { user, loading } = useSession();
  const navigate = useNavigate();
  const [reason, setReason] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>();
  const [params, setParams] = useSearchParams();
  const orderId = params.get("order_id");
  const [started, setStarted] = useState<Started>();
  const [changes, setChanges] = useState(0);
  const [payResult, setPayResult] = useState<string>();
  const [paid, setPaid] = useState<{ amount: number; purpose: string }>();

  useEffect(() => {
    if (!loading && !user) navigate("/login?next=/profile", { replace: true });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("kyc_verifications")
      .select("reason")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => setReason(data?.reason ?? null));
  }, [user, changes]);

  const loadProgress = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_progress");
    if (error) console.error("progress failed to load", error);
    else setProgress(data[0]);
  }, []);

  useEffect(() => {
    if (user && !orderId) void loadProgress();
  }, [user, orderId, loadProgress]);

  // Whatever our team, Cashfree or the ID check does shows up here without a reload.
  useLive(!!user && !orderId, () => {
    void loadProgress();
    setChanges((n) => n + 1);
  });

  // Back from Cashfree's page. Ask our server what happened before showing anything.
  useEffect(() => {
    if (!user || !orderId) return;
    supabase.functions
      .invoke<{ result: string; amount: number; purpose: string }>("cashfree", { body: { action: "check", order_id: orderId } })
      .then(({ data, error }) => {
        if (error) console.error("payment check failed", error);
        // The amount is missing for a minute after a release, until the server function is updated too.
        if (data?.result === "paid" && data.amount) setPaid(data);
        // Without an answer they may have paid, so never tell them to pay again.
        setPayResult(data?.result ?? "pending");
        setParams({}, { replace: true });
      });
  }, [user, orderId, setParams]);

  // Finished refunds are recorded, and the rider hears about one that has only started.
  const holding = !!progress && progress.first_paid && progress.paid_total > 0;
  useEffect(() => {
    if (!user || !holding) return setStarted(undefined);
    let left = false;
    const ask = () =>
      supabase.functions
        .invoke<{ recorded: boolean; started: { amount: number; started_on: string; method: string }[] }>("cashfree", { body: { action: "refunds" } })
        .then(({ data, error }) => {
          if (left) return;
          // Also while online payment is off. The page works without it.
          if (error || !data) return console.error("refund check failed", error);
          const last = data.started.at(-1);
          setStarted(last && { amount: data.started.reduce((sum, r) => sum + r.amount, 0), on: last.started_on, by: arrivesBy({ method: last.method, paid_on: last.started_on }) });
          if (data.recorded) void loadProgress();
        });
    void ask();
    // Cashfree does not tell us when a refund starts, so an open page asks once a minute.
    const timer = setInterval(() => !document.hidden && void ask(), 60_000);
    return () => {
      left = true;
      clearInterval(timer);
    };
  }, [user, holding, changes, loadProgress]);

  const version = `${changes}-${progress?.paid_total}-${progress?.refunded_total}`;
  const step = progress && currentStep(progress);
  // Everything they paid is on its way back, so nothing else is going on.
  const refunding = !!started && !!progress && !progress.started_on && started.amount >= progress.paid_total;
  const kycFailed = KYC_FAILED.includes(progress?.kyc_status ?? "");

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      {paid && <PaidCelebration {...paid} nextDue={progress?.next_due} onClose={() => setPaid(undefined)} />}
      <main className="flex-1 container mx-auto px-4 py-10 md:py-14 max-w-xl">
        {user && <EmailBar user={user} />}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-3xl">My account</h1>
          {progress && !refunding && <RiderStatusPill rider={progress} />}
        </div>

        {progress && !progress.started_on && <Journey progress={progress} started={started} className="mt-6" />}

        {orderId && <Notice title="We're checking your payment"><p className="text-muted-foreground">Please wait. Don't close this page.</p></Notice>}
        {payResult === "pending" && (
          <Notice title="We're waiting for your bank">
            <p className="text-muted-foreground">If money left your account, don't pay again. Your receipt shows here when it reaches us.</p>
          </Notice>
        )}
        {payResult === "unpaid" && (
          <Notice title="Your payment did not go through">
            <p className="text-muted-foreground">You can try again below. If money left your account, your bank will send it back.</p>
          </Notice>
        )}
        {step === "kyc" && (
          <Notice title={kycFailed ? "Let's try your ID check again" : "Check your ID"}>
            {kycFailed && (
              <p className="text-sm rounded-md bg-destructive/10 p-3">{reason ?? "Please try again with clear photos in good light."}</p>
            )}
            <p className="text-muted-foreground">Keep your Aadhaar ready, and your driving licence if you have one. It takes about 3 minutes.</p>
            <Button asChild variant="hero" size="lg" className="w-full"><Link to="/kyc">{kycFailed ? "Try again" : "Start"}</Link></Button>
          </Notice>
        )}
        {step === "kyc-wait" && (
          <Notice title="We're checking your ID">
            <p className="text-muted-foreground">Nothing to do now. The result shows here.</p>
          </Notice>
        )}
        {started && <RefundCard amount={started.amount} started={started} />}
        {step === "check" && !refunding && (
          <Notice title={progress?.first_paid ? "Payment received. Thank you!" : "We're checking your payment"}>
            <p className="text-muted-foreground">
              {progress?.first_paid
                ? "We're checking your details now. After that, we hand over your scooter."
                : "Nothing to do now. You'll see it here when we're done."}
            </p>
          </Notice>
        )}
        {step === "done" && !refunding && (
          <Notice title={progress?.ended_on ? "You have returned your scooter" : progress?.started_on ? "You're all set" : "Congratulations! You're approved"}>
            {progress?.ended_on ? (
              <p className="text-muted-foreground">Thank you for riding with Zypdrive.</p>
            ) : progress?.started_on ? (
              <p className="text-muted-foreground">Your scooter was delivered on {day(progress.started_on)}. Rent is due on the same day every month.</p>
            ) : (
              <p>We will contact you soon to arrange your scooter delivery. Your month starts on the day you get it.</p>
            )}
            <p className="text-muted-foreground">
              Need help with your scooter? Call{" "}
              <a className="text-primary hover:underline" href="tel:+919108721342">+91 91087 21342</a>.
            </p>
          </Notice>
        )}
        {step === "done" && progress && <RentCard progress={progress} onChange={loadProgress} />}
        {step === "rejected" && progress && (
          <Notice title="We couldn't approve your application">
            {progress.decision_reason && <p className="whitespace-pre-wrap break-words">{progress.decision_reason}</p>}
            <p className="text-muted-foreground">
              {isRefunded(progress) ? "Questions? Email" : "If you have paid, we will refund you in full. Questions? Email"}{" "}
              <a className="text-primary hover:underline" href="mailto:contact@zypdrive.com">contact@zypdrive.com</a>.
            </p>
          </Notice>
        )}
        {progress && (step === "refunded" || (step === "rejected" && isRefunded(progress))) && (
          <RefundCard amount={progress.refunded_total} onAgain={step === "refunded" ? loadProgress : undefined} />
        )}
        {step === "pay" && progress && <PayCard progress={progress} onChange={loadProgress} />}
        {user && step === "details" && <DocumentsCard userId={user.id} onChange={loadProgress} version={version} phone={user.phone ? `+${user.phone}` : undefined} />}

        {user && <PaymentsCard version={version} />}
        {user && <InvoicesCard version={version} />}
        {user && <HandoverCard version={version} />}

        {progress?.started_on && (
          <Fold title="Your journey">
            <Journey progress={progress} className="mt-2" />
          </Fold>
        )}

        {user && step && ["kyc-wait", "pay", "check", "done", "refunded"].includes(step) && (
          <Fold title="My details and documents">
            <DocumentsCard userId={user.id} onChange={loadProgress} heading={false} settled={progress?.documents_status === "approved"} version={version} />
          </Fold>
        )}

        {user && (
          <Fold title="Password and account">
            <AccountSettings user={user} />
          </Fold>
        )}

        <p className="mt-8 text-sm text-muted-foreground break-words">
          Signed in as {user?.email || prettyPhone(user?.phone ?? "")}.{" "}
          <button
            type="button"
            className="text-primary hover:underline"
            onClick={async () => {
              await supabase.auth.signOut();
              navigate("/", { replace: true });
            }}
          >
            Sign out
          </button>
        </p>
      </main>
      <Footer />
    </div>
  );
}
