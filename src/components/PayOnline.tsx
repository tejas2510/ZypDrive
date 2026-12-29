import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/payments";

type Cashfree = (options: { mode: string }) => { checkout: (options: { paymentSessionId: string; redirectTarget: string }) => Promise<{ error?: { message?: string } }> };

const PROBLEM: Record<string, string> = {
  pending: "We're waiting for your bank to finish your last payment. Please check again in a few minutes.",
  nothing_due: "There is nothing to pay now. Please refresh this page.",
};
const FAILED = "Something went wrong. Please try again in a minute.";

/** Cashfree only supports loading this from their own address. */
const loadCashfree = () =>
  new Promise<Cashfree>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    s.onload = () => resolve((window as unknown as { Cashfree: Cashfree }).Cashfree);
    s.onerror = () => reject(new Error("cashfree script failed to load"));
    document.head.append(s);
  });

/** The pay button, which opens Cashfree's page. `children` is shown only while online payment is off: our QR code and bank details. */
export default function PayOnline({ amount, onPaid, children }: { amount: number; onPaid: () => void; children: React.ReactNode }) {
  // undefined while loading, null when we could not find out.
  const [ready, setReady] = useState<boolean | null>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    supabase.functions.invoke<{ ready: boolean }>("cashfree", { body: { action: "ready" } }).then(({ data, error }) => {
      if (error) console.error("online payment check failed", error);
      setReady(data?.ready ?? null);
    });
  }, []);

  async function pay() {
    setBusy(true);
    setProblem(null);
    try {
      const { data, error } = await supabase.functions.invoke<{ result: string; session: string; mode: string }>("cashfree", { body: { action: "start" } });
      if (error) throw error;
      if (data?.result === "paid") {
        onPaid();
      } else if (data?.result !== "ok") {
        setProblem(PROBLEM[data?.result ?? ""] ?? FAILED);
      } else {
        const cashfree = (await loadCashfree())({ mode: data.mode });
        const { error: failed } = await cashfree.checkout({ paymentSessionId: data.session, redirectTarget: "_self" });
        if (failed) throw new Error(failed.message);
      }
    } catch (e) {
      console.error("online payment failed to open", e);
      setProblem(FAILED);
    }
    setBusy(false);
  }

  if (ready === undefined) return null;
  if (ready === null) return <p role="alert" className="text-sm rounded-md bg-destructive/10 p-3">{FAILED}</p>;
  if (!ready) return children;

  return (
    <div className="space-y-4">
      <Button variant="hero" size="lg" className="w-full" disabled={busy} onClick={() => void pay()}>
        {busy ? "Opening…" : t("Pay {amount}", { amount: rupees(amount) })}
      </Button>
      <p className="text-center text-sm text-muted-foreground">Scan a QR code or open any UPI app. Card and net banking work too.</p>
      {problem && <p role="alert" className="text-sm rounded-md bg-destructive/10 p-3">{problem}</p>}
    </div>
  );
}
