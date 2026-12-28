import { useState } from "react";
import { call } from "@/components/admin/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

type Field = "payee_name" | "upi_id" | "bank_name" | "account_name" | "account_number" | "ifsc";
export type PaymentDetails = Record<Field, string | null> & { gst_on: boolean };

const FIELDS: { key: Field; label: string; example: string }[] = [
  { key: "upi_id", label: "UPI ID", example: "yourname@bank" },
  { key: "payee_name", label: "Name riders see when they pay by UPI", example: "Name on your UPI account" },
  { key: "account_name", label: "Bank account name", example: "Name on the account" },
  { key: "account_number", label: "Bank account number", example: "0000000000" },
  { key: "ifsc", label: "IFSC", example: "ABCD0123456" },
  { key: "bank_name", label: "Bank and branch", example: "Bank name, branch" },
];

/** Where riders send money until online payment is built. */
export default function PaymentSettings({ details, onChange }: { details: PaymentDetails | null; onChange: () => Promise<void> }) {
  const [form, setForm] = useState<Partial<PaymentDetails>>(details ?? {});
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await call({ action: "save_payment_settings", settings: form });
      toast({ title: "Payment details saved. Your team was emailed about the change." });
      await onChange();
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
    }
    setBusy(false);
  }

  // GST is on until the team turns it off, also before anything has been saved here.
  const gstOn = details?.gst_on ?? true;

  async function switchGst(value: boolean) {
    setBusy(true);
    try {
      await call({ action: "set_gst", value });
      toast({ title: value ? "5% GST is now added to rent" : "GST is off" });
      await onChange();
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
    }
    setBusy(false);
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Card className="space-y-2 p-5">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="gst" className="font-heading text-xl">Add 5% GST to rent</Label>
          <Switch id="gst" checked={gstOn} disabled={busy} onCheckedChange={(v) => void switchGst(v)} />
        </div>
        <p className="text-sm text-muted-foreground">
          2.5% CGST and 2.5% SGST, added after any discount and never to the deposit. The website shows "+ 5% GST" next to prices while this is on.
          Riders who have already paid are not affected. Only collect GST if the business has a GST number.
        </p>
      </Card>
      <Card className="p-5">
        <form className="space-y-4" onSubmit={save}>
          <div>
            <h2 className="font-heading text-xl">Where riders pay you</h2>
            <p className="text-sm text-muted-foreground">
              Only riders who are ready to pay see this. The QR code is made from your UPI ID, with the amount filled in.
              Fill in UPI, a bank account, or both. With nothing here, riders are told your team will contact them.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.key} className="space-y-2">
                <Label htmlFor={`pay-${f.key}`}>{f.label}</Label>
                <Input
                  id={`pay-${f.key}`}
                  placeholder={f.example}
                  maxLength={100}
                  autoComplete="off"
                  value={form[f.key] ?? ""}
                  onChange={(e) => setForm((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <p className="text-sm">Check every character. Then send yourself ₹1 to be sure it works.</p>
          <Button type="submit" variant="hero" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </form>
      </Card>
    </div>
  );
}
