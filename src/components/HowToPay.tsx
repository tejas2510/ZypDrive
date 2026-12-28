import { t } from "@/i18n";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupees } from "@/lib/payments";

export type PayDetails = Database["public"]["Functions"]["payment_details"]["Returns"][number];

const PROBLEM: Record<string, string> = {
  invalid: "Please check the number and type it again.",
  used: "This number was already sent. Please check it, or call us on +91 91087 21342.",
  not_ready: "We already have your payment. Please refresh this page.",
};

function Copy({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="break-all font-medium">{value}</div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t("Copy {name}", { name: t(label) })}
        onClick={() => void navigator.clipboard.writeText(value).then(() => toast({ title: t("{name} copied", { name: t(label) }) }))}
      >
        Copy
      </Button>
    </div>
  );
}

/** The team's UPI QR and bank account, and where the rider sends the payment ID after paying. */
export default function HowToPay({ details: d, amount, onSent }: { details: PayDetails; amount: number; onSent: () => void }) {
  const [method, setMethod] = useState(d.upi_id ? "upi" : "bank");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const upi = method === "upi";
  // The UPI ID stays as it is: some UPI apps cannot read an encoded @.
  const link = `upi://pay?pa=${d.upi_id}&pn=${encodeURIComponent(d.payee_name ?? "")}&am=${amount}.00&cu=INR&tn=Zypdrive`;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.functions.invoke<{ result: string }>("documents", {
      body: { action: "claim_payment", method, reference },
    });
    setBusy(false);
    if (error || data?.result !== "ok") {
      setProblem(PROBLEM[data?.result ?? ""] ?? "Something went wrong. Please try again in a minute.");
      return;
    }
    onSent();
  }

  return (
    <div className="space-y-5">
      {d.upi_id && d.account_number && (
        <div role="group" aria-label="How do you want to pay?" className="grid grid-cols-2 gap-2">
          <Button type="button" variant={upi ? "default" : "outline"} aria-pressed={upi} onClick={() => setMethod("upi")}>UPI</Button>
          <Button type="button" variant={upi ? "outline" : "default"} aria-pressed={!upi} onClick={() => setMethod("bank")}>Bank transfer</Button>
        </div>
      )}

      {upi && d.upi_id ? (
        <div className="space-y-3">
          <div className="mx-auto w-fit rounded-lg bg-white p-4">
            <QRCodeSVG value={link} size={200} level="M" title={t("UPI QR code to pay {amount}", { amount: rupees(amount) })} />
          </div>
          <p className="text-center text-sm text-muted-foreground">Scan with any UPI app. On this phone? Copy the UPI ID and pay {rupees(amount)}.</p>
          <div className="divide-y rounded-lg border px-4">
            <Copy label="UPI ID" value={d.upi_id} />
            <div className="py-2">
              <div className="text-xs text-muted-foreground">Check this name before you pay</div>
              <div className="font-medium">{d.payee_name}</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="divide-y rounded-lg border px-4">
          <Copy label="Account name" value={d.account_name ?? ""} />
          <Copy label="Account number" value={d.account_number ?? ""} />
          <Copy label="IFSC" value={d.ifsc ?? ""} />
          <Copy label="Bank" value={d.bank_name ?? ""} />
        </div>
      )}

      <form className="space-y-2 border-t pt-5" onSubmit={send}>
        <Label htmlFor="payment-id" className="text-base">After paying, enter the {upi ? "UPI transaction ID" : "bank reference number"}</Label>
        <p id="payment-id-help" className="text-sm text-muted-foreground">
          {upi
            ? "Open the payment in your UPI app. It is a 12-digit number, also called UTR."
            : "It is in your bank app or SMS, also called UTR."}
        </p>
        <Input
          id="payment-id"
          aria-describedby="payment-id-help"
          required
          minLength={8}
          maxLength={50}
          inputMode={upi ? "numeric" : "text"}
          autoComplete="off"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        {problem && <p role="alert" className="text-sm rounded-md bg-destructive/10 p-3">{problem}</p>}
        <Button type="submit" variant="hero" size="lg" className="w-full" disabled={busy}>{busy ? "Sending…" : "I have paid"}</Button>
      </form>
    </div>
  );
}
