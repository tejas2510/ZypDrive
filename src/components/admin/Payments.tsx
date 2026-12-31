import { useCallback, useEffect, useState } from "react";
import { call, noInvoice } from "@/components/admin/api";
import ClaimBox, { type Claim } from "@/components/admin/ClaimBox";
import { day, METHODS, PURPOSES, rupees, savePdf, today, type Payment } from "@/lib/payments";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Line = Payment & { settles: boolean; recorded_by: string; removed_at: string | null };
const EMPTY = { kind: "received", amount: "", purpose: "first", method: "upi", reference: "", settles: false, email_rider: true };

const problem = (e: unknown) =>
  toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });

/** Money the team collected or returned itself. `due` is the first payment for this rider, or null before they fill in their details. */
export default function Payments({ userId, hasEmail, version, due, paid, firstPaid, rent, onChange }: {
  userId: string;
  hasEmail: boolean;
  version?: number;
  due: number | null;
  paid: number;
  firstPaid: boolean;
  /** The next rent, in words. */
  rent?: string;
  onChange: () => Promise<void>;
}) {
  const [lines, setLines] = useState<Line[]>();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [form, setForm] = useState({ ...EMPTY, purpose: firstPaid ? "rent" : "first" });
  const [paidOn, setPaidOn] = useState(today);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const set = <K extends keyof typeof EMPTY>(field: K, value: (typeof EMPTY)[K]) => setForm((f) => ({ ...f, [field]: value }));

  const refresh = useCallback(async () => {
    try {
      const data = await call<{ payments: Line[]; claim: Claim | null }>({ action: "view_payments", user_id: userId });
      setLines(data.payments);
      setClaim(data.claim);
    } catch (e) {
      problem(e);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh, version]);

  const refund = form.kind === "refund";
  const amount = Number(form.amount);
  const short = !refund && !firstPaid && form.purpose === "first" && due !== null && amount > 0 ? due - paid - amount : 0;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { emailed, invoice: made } = await call<{ emailed: boolean | null; invoice?: string }>({
        action: "add_payment",
        user_id: userId,
        payment: {
          amount,
          is_refund: refund,
          purpose: form.purpose,
          method: form.method,
          reference: form.reference,
          paid_on: paidOn,
          settles: short > 0 && form.settles,
          email_rider: hasEmail && form.email_rider,
        },
      });
      toast(
        emailed === false
          ? { title: "Saved, but the email did not go out", variant: "destructive" }
          : { title: `${rupees(amount)} ${refund ? "refund" : "payment"} saved${emailed ? ", and the rider was emailed" : ""}`, description: noInvoice(made) },
      );
      setForm((f) => ({ ...EMPTY, purpose: "rent", method: f.method }));
      setPaidOn(today());
    } catch (err) {
      problem(err);
    }
    await Promise.all([refresh(), onChange()]);
    setBusy(false);
  }

  async function invoice(line: Line) {
    setBusy(true);
    try {
      savePdf(await call<{ name: string; pdf: string }>({ action: "payment_invoice", user_id: userId, value: line.id }));
      await onChange();
    } catch (e) {
      problem(e);
    }
    setBusy(false);
  }

  async function remove(line: Line) {
    if (removing !== line.id) return setRemoving(line.id);
    setRemoving(undefined);
    setBusy(true);
    try {
      await call({ action: "remove_payment", user_id: userId, value: line.id });
      toast({ title: "Line removed" });
    } catch (e) {
      problem(e);
    }
    await Promise.all([refresh(), onChange()]);
    setBusy(false);
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="font-medium">Payments</div>
        <p className="text-muted-foreground">
          {paid > 0 ? `${rupees(paid)} received in total. ` : "Nothing received yet. "}
          {firstPaid ? rent ?? "First payment done." : due !== null && `First payment due: ${rupees(due - paid)}.`}
        </p>
      </div>

      {claim && (
        <ClaimBox hasEmail={hasEmail}
          key={claim.id}
          userId={userId}
          claim={claim}
          onDone={async () => {
            await Promise.all([refresh(), onChange()]);
          }}
        />
      )}

      {lines && lines.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className={cn("min-w-0", l.removed_at && "text-muted-foreground line-through")}>
                <div className="font-medium">{l.is_refund ? `Refund of ${rupees(l.amount)}` : rupees(l.amount)} · {PURPOSES[l.purpose]}</div>
                <div className="break-all text-xs text-muted-foreground">
                  {[METHODS[l.method], l.reference, day(l.paid_on), l.settles && "accepted as full", `by ${l.recorded_by}`].filter(Boolean).join(" · ")}
                </div>
              </div>
              {l.removed_at ? <span className="text-xs text-muted-foreground">Removed</span> : (
                <div className="flex gap-2">
                  {!l.is_refund && l.purpose !== "other" && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => void invoice(l)}>Invoice</Button>
                  )}
                  <Button variant="outline" size="sm" disabled={busy} onBlur={() => setRemoving(undefined)} onClick={() => void remove(l)}>
                    {removing === l.id ? "Remove this line?" : "Remove"}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <details>
        <summary className="cursor-pointer font-medium text-primary">Record a payment or refund yourself</summary>
        <form className="mt-3 space-y-3 rounded-lg border p-4" onSubmit={add}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="p-kind">What happened</Label>
              <Select value={form.kind} onValueChange={(v) => set("kind", v)}>
                <SelectTrigger id="p-kind"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="received">Rider paid us</SelectItem><SelectItem value="refund">We refunded the rider</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-amount">Amount (₹)</Label>
              <Input id="p-amount" type="number" required min={1} max={1000000} step={1} value={form.amount} onChange={(e) => set("amount", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-purpose">For</Label>
              <Select value={form.purpose} onValueChange={(v) => set("purpose", v)}>
                <SelectTrigger id="p-purpose"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(PURPOSES).map(([k, name]) => <SelectItem key={k} value={k}>{name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-method">How</Label>
              <Select value={form.method} onValueChange={(v) => set("method", v)}>
                <SelectTrigger id="p-method"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(METHODS).map(([k, name]) => <SelectItem key={k} value={k}>{name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-reference">UPI or bank reference (optional)</Label>
              <Input id="p-reference" maxLength={60} autoComplete="off" value={form.reference} onChange={(e) => set("reference", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-date">Date</Label>
              <Input id="p-date" type="date" required max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </div>
          </div>
          {refund && <p className="rounded-md bg-muted p-3">Only for refunds made another way. A refund made in Cashfree is added here by itself.</p>}
          {short > 0 && (
            <div className="flex items-start gap-2 rounded-md bg-muted p-3">
              <Checkbox id="p-settles" checked={form.settles} onCheckedChange={(v) => set("settles", v === true)} />
              <Label htmlFor="p-settles" className="leading-5">
                This is {rupees(short)} less than what's due. Accept it as the full first payment.
              </Label>
            </div>
          )}
          {hasEmail && <div className="flex items-start gap-2">
            <Checkbox id="p-email" checked={form.email_rider} onCheckedChange={(v) => set("email_rider", v === true)} />
            <Label htmlFor="p-email" className="leading-5">Email the rider a receipt</Label>
          </div>}
          <Button type="submit" variant="outline" disabled={busy}>{refund ? "Save refund" : "Save payment"}</Button>
        </form>
      </details>
    </div>
  );
}
