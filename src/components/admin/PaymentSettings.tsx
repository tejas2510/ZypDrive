import { useState } from "react";
import { call } from "@/components/admin/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_PRICES } from "@/hooks/usePrices";
import { rupees } from "@/lib/payments";

type Field = "payee_name" | "upi_id" | "bank_name" | "account_name" | "account_number" | "ifsc";
type Business = "business_name" | "business_address" | "gstin" | "sac";
export type PaymentDetails = Record<Field | Business, string | null> & { gst_on: boolean; monthly_price: number; onboarding_fee: number };

const FIELDS: { key: Field; label: string; example: string }[] = [
  { key: "upi_id", label: "UPI ID", example: "yourname@bank" },
  { key: "payee_name", label: "Name riders see when they pay by UPI", example: "Name on your UPI account" },
  { key: "account_name", label: "Bank account name", example: "Name on the account" },
  { key: "account_number", label: "Bank account number", example: "0000000000" },
  { key: "ifsc", label: "IFSC", example: "ABCD0123456" },
  { key: "bank_name", label: "Bank and branch", example: "Bank name, branch" },
];

const CASHFREE = {
  off: "Off. Our server does not have your Cashfree keys yet, so riders pay by QR or bank transfer.",
  test: "Test keys. No real money moves, and only your team's accounts can see the button. Riders pay by QR or bank transfer.",
  live: "On. Riders pay by UPI, card or net banking, and do not see your QR code or bank details. Payments are recorded by themselves, and the rider gets a receipt. To refund one, do it in the Cashfree dashboard. It is recorded here by itself, and Cashfree emails the rider.",
};

/** Online payment, and where riders send money while it is off. */
export default function PaymentSettings({ details, cashfree, onChange }: {
  details: PaymentDetails | null;
  cashfree: keyof typeof CASHFREE;
  onChange: () => Promise<void>;
}) {
  const [form, setForm] = useState<Partial<PaymentDetails>>(details ?? {});
  // Text, so a box can be empty while typing.
  const [monthly, setMonthly] = useState(String(details?.monthly_price ?? DEFAULT_PRICES.monthly));
  const [fee, setFee] = useState(String(details?.onboarding_fee ?? DEFAULT_PRICES.fee));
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

  async function savePrices(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await call({ action: "save_prices", settings: { monthly_price: Number(monthly), onboarding_fee: Number(fee) } });
      toast({ title: "Prices saved. The website shows them now." });
      await onChange();
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
    }
    setBusy(false);
  }

  async function saveBusiness(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await call({ action: "save_business", settings: form });
      toast({ title: "Invoice details saved" });
      await onChange();
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
    }
    setBusy(false);
  }
  const set = (key: Business) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((v) => ({ ...v, [key]: e.target.value }));

  // GST is on until the team turns it off, also before anything has been saved here.
  const gstOn = details?.gst_on ?? true;

  async function switchGst(value: boolean) {
    setBusy(true);
    try {
      await call({ action: "set_gst", value });
      toast({ title: value ? "Invoices now show 5% GST" : "GST is off" });
      await onChange();
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
    }
    setBusy(false);
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Card className="p-5">
        <form className="space-y-4" onSubmit={savePrices}>
          <div>
            <h2 className="font-heading text-xl">Prices</h2>
            <p className="text-sm text-muted-foreground">What riders pay, with GST already in it. The website, the payment page and the terms all use these.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="price-monthly">Rent for a month (₹)</Label>
              <Input id="price-monthly" type="number" required min={1000} max={50000} step={1} value={monthly} onChange={(e) => setMonthly(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="price-fee">Onboarding fee, paid once (₹)</Label>
              <Input id="price-fee" type="number" required min={1} max={50000} step={1} value={fee} onChange={(e) => setFee(e.target.value)} />
            </div>
          </div>
          <p className="rounded-md bg-muted p-3 text-sm">
            A new rider pays <span className="font-medium">{rupees(Number(monthly) + Number(fee))}</span> first, then <span className="font-medium">{rupees(Number(monthly))}</span> a month.
            Riders who already have a scooter pay the new rent from their next unpaid month. What they have paid does not change.
          </p>
          <Button type="submit" variant="hero" disabled={busy}>{busy ? "Saving…" : "Save prices"}</Button>
        </form>
      </Card>
      <Card className="space-y-2 p-5">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="gst" className="font-heading text-xl">Show 5% GST on invoices</Label>
          <Switch id="gst" checked={gstOn} disabled={busy} onCheckedChange={(v) => void switchGst(v)} />
        </div>
        <p className="text-sm text-muted-foreground">
          2.5% CGST and 2.5% SGST. Your prices already include it, so riders pay the same with this on or off. While it is on, invoices show the GST part, and the website says "GST included".
          Only turn it on if the business has a GST number.
        </p>
      </Card>
      <Card className="space-y-2 p-5">
        <h2 className="font-heading text-xl">Online payment with Cashfree</h2>
        <p className="text-sm text-muted-foreground">{CASHFREE[cashfree]}</p>
      </Card>
      <Card className="p-5">
        <form className="space-y-4" onSubmit={save}>
          <div>
            <h2 className="font-heading text-xl">Where riders pay you</h2>
            <p className="text-sm text-muted-foreground">
              Used only while online payment is off. Only riders who are ready to pay see this. The QR code is made from your UPI ID, with the amount filled in.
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
      <Card className="p-5">
        <form className="space-y-4" onSubmit={saveBusiness}>
          <div>
            <h2 className="font-heading text-xl">Your details on invoices</h2>
            <p className="text-sm text-muted-foreground">
              Riders get a PDF invoice with their receipt once this is filled in. Copy it exactly from your GST certificate.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="biz-name">Business name</Label>
            <Input id="biz-name" required maxLength={100} autoComplete="off" value={form.business_name ?? ""} onChange={set("business_name")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="biz-address">Business address</Label>
            <Textarea id="biz-address" required maxLength={300} rows={3} value={form.business_address ?? ""} onChange={set("business_address")} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="biz-gstin">GST number (needed while GST is on)</Label>
              <Input id="biz-gstin" maxLength={20} autoComplete="off" required={gstOn} value={form.gstin ?? ""} onChange={set("gstin")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="biz-sac">Service code (SAC)</Label>
              <Input id="biz-sac" maxLength={6} inputMode="numeric" autoComplete="off" value={form.sac ?? "9973"} onChange={set("sac")} />
            </div>
          </div>
          <Button type="submit" variant="hero" disabled={busy}>{busy ? "Saving…" : "Save invoice details"}</Button>
        </form>
      </Card>
    </div>
  );
}
