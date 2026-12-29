import { useState } from "react";
import { call } from "@/components/admin/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type Coupon = {
  code: string;
  rupees_off: number | null;
  percent_off: number | null;
  every_month: boolean;
  applies_to: "rent" | "fee" | "both" | "bill";
  max_riders: number;
  only_email: string | null;
  last_day: string | null;
  active: boolean;
};

const EMPTY = { code: "", amount: "", unit: "rupees", applies_to: "rent", months: "first", max_riders: "1", only_email: "", last_day: "" };
const TARGETS: Record<Coupon["applies_to"], string> = { rent: "Rent", fee: "Onboarding fee", both: "Rent and onboarding fee", bill: "Final bill" };
// Codes end at midnight in India, whatever the admin's own time zone is.
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** `used` is how many riders have each code or paid with it, and `emails` are the riders' login emails. */
export default function Coupons({ coupons, used, emails, onChange }: { coupons: Coupon[]; used: Record<string, number>; emails: string[]; onChange: () => Promise<void> }) {
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string>();
  const set = (field: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [field]: value }));

  // The same limits as the server: the onboarding fee is ₹2,000, and nobody can pay nothing at all.
  const most = form.unit === "percent" ? (["both", "bill"].includes(form.applies_to) ? 99 : 100) : ["rent", "bill"].includes(form.applies_to) ? 5999 : 2000;
  const off = `${form.unit === "percent" ? `${form.amount || 0}%` : `₹${Number(form.amount || 0).toLocaleString("en-IN")}`} off`;
  const months = form.months === "every" ? "every month's rent" : "the first month's rent";
  const summary = { rent: `${off} ${months}`, fee: `${off} the onboarding fee`, both: `${off} ${months}, and ${off} the onboarding fee`, bill: `${off} the first bill, with GST and the onboarding fee in it` }[form.applies_to];

  async function run(work: () => Promise<string>) {
    setBusy(true);
    try {
      toast({ title: await work() });
    } catch (e) {
      toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });
    }
    await onChange();
    setBusy(false);
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      const { code } = await call<{ code: string }>({
        action: "add_coupon",
        coupon: {
          code: form.code,
          amount: Number(form.amount),
          unit: form.unit,
          applies_to: form.applies_to,
          every_month: form.months === "every",
          max_riders: Number(form.max_riders),
          only_email: form.only_email,
          last_day: form.last_day,
        },
      });
      setForm(EMPTY);
      return `Code ${code} is ready to share`;
    });
  }

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <form className="space-y-4" onSubmit={add}>
          <h2 className="font-heading text-xl">New promo code</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="c-amount">Discount</Label>
              <div className="flex gap-2">
                <Input id="c-amount" type="number" required min={1} max={most} step={1} value={form.amount} onChange={(e) => set("amount")(e.target.value)} />
                <Select value={form.unit} onValueChange={set("unit")}>
                  <SelectTrigger className="w-20 shrink-0" aria-label="Rupees or percent"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="rupees">₹</SelectItem><SelectItem value="percent">%</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-target">Off what?</Label>
              <Select value={form.applies_to} onValueChange={set("applies_to")}>
                <SelectTrigger id="c-target"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(TARGETS).map(([k, name]) => <SelectItem key={k} value={k}>{name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-months">Which rent?</Label>
              <Select value={form.months} onValueChange={set("months")} disabled={["fee", "bill"].includes(form.applies_to)}>
                <SelectTrigger id="c-months"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="first">First month only</SelectItem><SelectItem value="every">Every month</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-uses">How many riders can use it</Label>
              <Input id="c-uses" type="number" required min={1} max={100000} step={1} value={form.max_riders} onChange={(e) => set("max_riders")(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-last">Last day (optional)</Label>
              <Input id="c-last" type="date" min={today()} value={form.last_day} onChange={(e) => set("last_day")(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-email">Only for this rider's login email (optional)</Label>
              <Input id="c-email" type="email" list="rider-emails" autoComplete="off" value={form.only_email} onChange={(e) => set("only_email")(e.target.value)} />
              <datalist id="rider-emails">{emails.map((e) => <option key={e} value={e} />)}</datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-code">Your own code (optional)</Label>
              <Input id="c-code" placeholder="Leave empty to generate one" maxLength={20} value={form.code} onChange={(e) => set("code")(e.target.value.toUpperCase())} />
            </div>
          </div>
          <p className="rounded-md bg-muted p-3 text-sm">
            This code gives <span className="font-medium">{summary}</span>. {form.applies_to === "bill" ? "The rider pays exactly that much less." : "GST is worked out after the discount."}
          </p>
          <Button type="submit" variant="hero" disabled={busy}>Create code</Button>
        </form>
      </Card>

      {coupons.length === 0 ? <p className="text-sm text-muted-foreground">No codes yet.</p> : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>Code</TableHead><TableHead>Discount</TableHead><TableHead>Who</TableHead><TableHead>Used</TableHead><TableHead>Last day</TableHead><TableHead>On</TableHead><TableHead><span className="sr-only">Delete</span></TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {coupons.map((c) => (
              <TableRow key={c.code}>
                <TableCell>
                  <Button
                    variant="outline"
                    size="sm"
                    className="font-mono"
                    title="Copy this code"
                    onClick={() => void navigator.clipboard.writeText(c.code).then(() => toast({ title: `${c.code} copied` }))}
                  >
                    {c.code}
                  </Button>
                </TableCell>
                <TableCell>
                  {c.percent_off !== null ? `${c.percent_off}%` : `₹${c.rupees_off?.toLocaleString("en-IN")}`} off {c.applies_to === "bill" ? "the first bill" : <>{c.applies_to === "both" ? "both: " : ""}{c.applies_to !== "fee" && (c.every_month ? "every month" : "the first month")}{c.applies_to === "both" && " and "}{c.applies_to !== "rent" && "the onboarding fee"}</>}
                </TableCell>
                <TableCell className="break-all">{c.only_email ?? "Anyone"}</TableCell>
                <TableCell>{used[c.code] ?? 0} of {c.max_riders}</TableCell>
                <TableCell className="whitespace-nowrap">{c.last_day ? <>{c.last_day}{c.last_day < today() && " (ended)"}</> : "No end date"}</TableCell>
                <TableCell>
                  <Switch
                    aria-label={`${c.code} is on`}
                    checked={c.active}
                    disabled={busy}
                    onCheckedChange={(value) =>
                      void run(async () => {
                        await call({ action: "set_coupon", coupon: c.code, value });
                        return value ? `${c.code} is on` : `${c.code} is off. Riders who already added it keep it.`;
                      })
                    }
                  />
                </TableCell>
                <TableCell>
                  {/* A used code stays, because payments point to it. It can only be turned off. */}
                  {!used[c.code] && (
                    <Button
                      variant={deleting === c.code ? "destructive" : "ghost"}
                      size="sm"
                      aria-label={deleting === c.code ? `Yes, delete ${c.code}` : `Delete ${c.code}`}
                      disabled={busy}
                      onBlur={() => setDeleting(undefined)}
                      onClick={() => {
                        if (deleting !== c.code) return setDeleting(c.code);
                        setDeleting(undefined);
                        void run(async () => {
                          await call({ action: "delete_coupon", coupon: c.code });
                          return `${c.code} is deleted`;
                        });
                      }}
                    >
                      {deleting === c.code ? "Yes, delete" : "Delete"}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
