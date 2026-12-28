import { useState } from "react";
import { call } from "@/components/admin/api";
import { PLAN_NAMES, when, type Rider } from "@/components/admin/riders";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { day, dueText, rupees } from "@/lib/payments";
import { cn } from "@/lib/utils";

export type RentSettings = { rent_reminders_on: boolean; rent_steps: number[]; rent_repeat: number };
const DEFAULTS: RentSettings = { rent_reminders_on: true, rent_steps: [-3, 0, 2, 5, 9, 14], rent_repeat: 7 };

/** Opens WhatsApp with the message ready. The team presses send. */
function whatsapp(r: Rider) {
  const digits = (r.phone ?? "").replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits.replace(/^0(?=\d{10}$)/, "91");
  const text = `Hi, this is Zypdrive. Your scooter rent of ${rupees(r.rent_due ?? 0)} ${(r.days_late ?? 0) > 0 ? `was due on ${day(r.next_due!)}` : `is due on ${day(r.next_due!)}`}. You can pay here: https://www.zypdrive.com/profile`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

const numbers = (text: string) => text.split(/[\s,]+/).filter(Boolean).map(Number);

function Reminders({ settings, onChange }: { settings: RentSettings; onChange: () => Promise<void> }) {
  const [on, setOn] = useState(settings.rent_reminders_on);
  const [before, setBefore] = useState(settings.rent_steps.filter((n) => n < 0).map((n) => -n).sort((a, b) => b - a).join(", "));
  const [after, setAfter] = useState(settings.rent_steps.filter((n) => n >= 0).sort((a, b) => a - b).join(", "));
  const [repeat, setRepeat] = useState(String(settings.rent_repeat));
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      // -0 is not a day before, so 0 typed in the first box still means the due date.
      const rent_steps = [...numbers(before).map((n) => (n === 0 ? 0 : -n)), ...numbers(after)];
      await call({ action: "save_reminders", settings: { rent_reminders_on: on, rent_steps, rent_repeat: Number(repeat) } });
      toast({ title: "Reminder settings saved" });
      await onChange();
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
    }
    setBusy(false);
  }

  return (
    <Card className="max-w-2xl p-5">
      <form className="space-y-4" onSubmit={save}>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="reminders-on" className="font-heading text-xl">Rent reminder emails</Label>
          <Switch id="reminders-on" checked={on} onCheckedChange={setOn} />
        </div>
        <p className="text-sm text-muted-foreground">
          Riders are emailed on these days until they pay. On the same days you get one email with everyone who is late or due soon.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="days-before">Days before</Label>
            <Input id="days-before" inputMode="numeric" autoComplete="off" placeholder="3" value={before} onChange={(e) => setBefore(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="days-after">Days after (0 is the due date)</Label>
            <Input id="days-after" autoComplete="off" placeholder="0, 2, 5, 9, 14" value={after} onChange={(e) => setAfter(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="days-repeat">Then every … days (0 stops)</Label>
            <Input id="days-repeat" type="number" min={0} max={60} required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </div>
        </div>
        <Button type="submit" variant="hero" disabled={busy}>{busy ? "Saving…" : "Save reminders"}</Button>
      </form>
    </Card>
  );
}

/** Everyone with a scooter, the latest payers first, and when reminders go out. */
export default function Rents({ riders, settings, open, onChange }: {
  riders: Rider[];
  settings: Partial<RentSettings> | null;
  open: (id: string) => void;
  onChange: () => Promise<void>;
}) {
  const late = riders.filter((r) => (r.days_late ?? 0) > 0);
  // Not the ones who say they have paid.
  const toRemind = late.filter((r) => !r.payment_claimed);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);

  async function remind(who: Rider[]) {
    setSure(false);
    setBusy(true);
    let sent = 0;
    let problem = "";
    for (const r of who) {
      try {
        await call({ action: "remind_rent", user_id: r.user_id });
        sent++;
      } catch (e) {
        problem = `${r.login_email}: ${(e as Error).message}`;
      }
    }
    toast({
      title: sent === 1 && who.length === 1 ? `Reminder sent to ${who[0].login_email}` : `${sent} of ${who.length} reminders sent`,
      description: problem || undefined,
      variant: problem ? "destructive" : "default",
    });
    await onChange();
    setBusy(false);
  }

  return (
    <div className="space-y-6">
      {riders.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody has a scooter yet. Riders show up here once you press "Scooter delivered" on them.</p>
      ) : (
        <div className="space-y-4">
          <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-md p-3 text-sm font-medium", late.length ? "bg-destructive/10" : "bg-success/10")}>
            {late.length ? `${late.length} late, ${rupees(late.reduce((sum, r) => sum + (r.rent_due ?? 0), 0))} owed.` : "Nobody is late."}
            {toRemind.length > 1 && (
              <Button variant="outline" size="sm" disabled={busy} onBlur={() => setSure(false)} onClick={() => (sure ? void remind(toRemind) : setSure(true))}>
                {busy ? "Sending…" : sure ? `Email all ${toRemind.length} now?` : "Remind everyone late"}
              </Button>
            )}
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rider</TableHead>
                <TableHead>Rent</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Delivered</TableHead>
                <TableHead>Last reminder</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {riders.map((r) => (
                <TableRow key={r.user_id}>
                  <TableCell>
                    {r.login_email}
                    <div className="text-xs text-muted-foreground">{[r.plan && PLAN_NAMES[r.plan], r.phone].filter(Boolean).join(", ")}</div>
                  </TableCell>
                  <TableCell>
                    {r.payment_claimed ? (
                      <span className="font-medium text-orange-700 dark:text-orange-300">Says they paid. Check your bank</span>
                    ) : r.next_due ? (
                      <>
                        <span className={cn("font-medium", (r.days_late ?? 0) > 0 && "text-destructive")}>{dueText(r.days_late ?? 0).replace(/^./, (c) => c.toUpperCase())}</span>
                        <div className="text-xs text-muted-foreground">{day(r.next_due)}</div>
                      </>
                    ) : "Nothing owed"}
                    {r.ended_on && <div className="text-xs text-muted-foreground">Returned {day(r.ended_on)}</div>}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{r.next_due ? rupees(r.rent_due ?? 0) : "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">{day(r.started_on!)}</TableCell>
                  <TableCell className="whitespace-nowrap">{when(r.reminded_at ?? null)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      {!!r.rent_due && !r.payment_claimed && (
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => void remind([r])}>Send reminder</Button>
                      )}
                      {r.next_due && r.phone && !r.payment_claimed && (r.days_late ?? 0) >= -7 && (
                        <Button asChild variant="outline" size="sm"><a href={whatsapp(r)} target="_blank" rel="noopener noreferrer">WhatsApp</a></Button>
                      )}
                      <Button variant="outline" size="sm" onClick={() => open(r.user_id)}>Open</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Reminders settings={{ ...DEFAULTS, ...settings }} onChange={onChange} />
    </div>
  );
}
