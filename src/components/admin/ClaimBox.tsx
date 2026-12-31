import { useState } from "react";
import { call, noInvoice } from "@/components/admin/api";
import { METHODS, rupees } from "@/lib/payments";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type Claim = { id: string; amount: number; method: string; reference: string; created_at: string };

/** A rider says they have paid. The team checks the bank before confirming. */
export default function ClaimBox({ userId, hasEmail, claim, onDone }: { userId: string; hasEmail: boolean; claim: Claim; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState(String(claim.amount));
  const [refusing, setRefusing] = useState(false);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);

  async function act(body: { action: string } & Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      const { emailed, invoice } = await call<{ emailed?: boolean; invoice?: string }>({ ...body, user_id: userId, value: claim.id });
      if (emailed === false && hasEmail) toast({ title: "Saved, but the email did not go out", variant: "destructive" });
      else toast({ title: done, description: noInvoice(invoice) });
    } catch (e) {
      toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });
    }
    await onDone();
    setBusy(false);
  }

  return (
    <div className="space-y-3 rounded-lg border-2 border-orange-500/60 p-4">
      <div>
        <div className="font-medium">The rider says they paid {rupees(claim.amount)}</div>
        <p className="break-all">{METHODS[claim.method]}, payment ID <span className="font-mono font-semibold">{claim.reference}</span></p>
        <p className="text-muted-foreground">
          Sent {new Date(claim.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. Find it in your bank or UPI app first. A screenshot from the rider is not proof.
        </p>
      </div>
      {refusing ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act({ action: "reject_claim", reason: why }, hasEmail ? "Rider emailed" : "The rider sees this on their account");
          }}
        >
          <Input
            aria-label="Why you could not confirm the payment"
            placeholder="Reason, sent to the rider"
            className="min-w-52 flex-1"
            autoFocus
            required
            maxLength={300}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={busy}>Tell the rider</Button>
          <Button type="button" variant="outline" onClick={() => setRefusing(false)}>Cancel</Button>
        </form>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act({ action: "confirm_claim", amount: Number(amount) }, hasEmail ? "Payment confirmed, and the rider was emailed a receipt" : "Payment confirmed");
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="claim-amount">Amount you received (₹)</Label>
            <Input id="claim-amount" type="number" required min={1} max={1000000} step={1} className="w-40" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <Button type="submit" variant="hero" disabled={busy}>I have this money</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setRefusing(true)}>Can't find it</Button>
        </form>
      )}
    </div>
  );
}
