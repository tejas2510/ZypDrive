import { useState } from "react";
import { call } from "@/components/admin/api";
import { hasEmail, type Action, type Rider } from "@/components/admin/riders";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { day, dueText, rupees } from "@/lib/payments";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** When an approved rider got the scooter, and when they gave it back. Rent runs between the two. */
export default function Delivery({ rider, run, load }: { rider: Rider; run: (body: Action, done: string) => Promise<void>; load: () => Promise<void> }) {
  const [delivered, setDelivered] = useState(rider.started_on ?? today());
  const [returned, setReturned] = useState(today);
  const [open, setOpen] = useState<"date" | "return">();
  const [busy, setBusy] = useState(false);
  const [lowSpeed, setLowSpeed] = useState(false);

  async function deliver(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { emailed } = await call<{ emailed: boolean | null }>({ action: "set_delivered", user_id: rider.user_id, value: delivered, low_speed: lowSpeed });
      toast(
        emailed === false && !hasEmail(rider)
          ? { title: "Scooter delivered", description: "They have no email, so tell them yourself when rent is due." }
          : emailed === false
          ? { title: "Saved, but the email did not go out", description: "Please tell the rider yourself.", variant: "destructive" }
          : { title: emailed ? "Scooter delivered, and the rider was emailed" : "Delivery date changed" },
      );
      setOpen(undefined);
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
    }
    await load();
    setBusy(false);
  }

  const dateForm = (
    <form className="flex flex-wrap items-end gap-2" onSubmit={deliver}>
      {!rider.started_on && !rider.has_licence && (
        <div className="w-full space-y-3 rounded-md bg-orange-500/10 p-3">
          <p className="font-medium">No driving licence. Do not give this rider an RTO-registered scooter.</p>
          <div className="flex items-start gap-2">
            <Checkbox id="low-speed" required checked={lowSpeed} onCheckedChange={(v) => setLowSpeed(v === true)} />
            <Label htmlFor="low-speed" className="leading-5">This is a low-speed scooter, under 25 km/h</Label>
          </div>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="delivered-on">Delivered on</Label>
        <Input id="delivered-on" type="date" required className="w-44" max={today()} value={delivered} onChange={(e) => setDelivered(e.target.value)} />
      </div>
      <Button type="submit" variant="hero" disabled={busy}>{rider.started_on ? "Save date" : "Scooter delivered"}</Button>
      {rider.started_on && <Button type="button" variant="outline" onClick={() => setOpen(undefined)}>Cancel</Button>}
    </form>
  );

  if (!rider.started_on) {
    return (
      <div className="space-y-3">
        {dateForm}
        <p className="text-muted-foreground">Rent is due on this day of every month from now on. {hasEmail(rider) ? "The rider gets an email." : "The rider has no email, so tell them yourself."}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p>
        Delivered on <span className="font-medium">{day(rider.started_on)}</span>
        {rider.ended_on && <>, returned on <span className="font-medium">{day(rider.ended_on)}</span></>}.{" "}
        {rider.next_due ? (
          <>{(rider.days_late ?? 0) > 0 ? "Rent owed" : "Next rent"}: <span className="font-medium">{rupees(rider.rent_due ?? 0)}, {day(rider.next_due)}, {dueText(rider.days_late ?? 0)}</span>.</>
        ) : rider.ended_on && "No rent owed."}
      </p>
      {open === "date" ? dateForm : open === "return" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setOpen(undefined);
            void run({ action: "set_returned", user_id: rider.user_id, value: returned }, "Scooter returned. No more rent from that day");
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="returned-on">Returned on</Label>
            <Input id="returned-on" type="date" required className="w-44" min={rider.started_on} max={today()} value={returned} onChange={(e) => setReturned(e.target.value)} />
          </div>
          <Button type="submit" variant="hero">Scooter returned</Button>
          <Button type="button" variant="outline" onClick={() => setOpen(undefined)}>Cancel</Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {rider.ended_on ? (
            <Button variant="outline" onClick={() => void run({ action: "set_returned", user_id: rider.user_id, value: null }, "The rider has the scooter again")}>Undo return</Button>
          ) : (
            <Button variant="outline" onClick={() => setOpen("return")}>Scooter returned</Button>
          )}
          <Button variant="outline" onClick={() => setOpen("date")}>Change delivery date</Button>
        </div>
      )}
    </div>
  );
}
