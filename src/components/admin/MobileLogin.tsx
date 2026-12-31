import { useState } from "react";
import { call } from "@/components/admin/api";
import { whatsapp, type Action, type Rider } from "@/components/admin/riders";
import PhoneInput from "@/components/PhoneInput";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { fullNumber, prettyPhone } from "@/lib/phone";

/** For a rider who signs in with a mobile number and has no email: what our team does by email for everyone else. */
export default function MobileLogin({ rider, ask }: { rider: Rider; ask: (question: { text: string; body: Action; done: string }) => void }) {
  const [open, setOpen] = useState<"password" | "phone">();
  const [password, setPassword] = useState<string>();
  const [country, setCountry] = useState("IN");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const chat = whatsapp(rider, "Hi, this is Zypdrive.");

  const failed = (description: string) => toast({ title: "That didn't work", description, variant: "destructive" });

  async function newPassword() {
    setBusy(true);
    try {
      setPassword((await call<{ password: string }>({ action: "new_password", user_id: rider.user_id })).password);
      setOpen(undefined);
    } catch (e) {
      failed((e as Error).message);
    }
    setBusy(false);
  }

  function changePhone(e: React.FormEvent) {
    e.preventDefault();
    const value = fullNumber(country, phone);
    if (!value) return failed("Please check the mobile number.");
    ask({
      text: `Change the sign-in number from ${prettyPhone(rider.login_email)} to ${prettyPhone(value)}? They must use the new one from now on.`,
      body: { action: "set_phone", user_id: rider.user_id, value },
      done: "Mobile number changed",
    });
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p>Nothing is emailed to this rider. Message or call them.</p>
      {password && (
        <div role="status" className="space-y-1 rounded-md bg-success/10 p-3">
          <p>New password: <span className="select-all font-mono text-base font-semibold">{password}</span></p>
          <p className="text-muted-foreground">Tell the rider now. It is not shown again. They can change it under "Password and account".</p>
        </div>
      )}
      {open === "password" ? (
        <div className="space-y-3 rounded-md bg-orange-500/10 p-3">
          <p>
            <span className="font-medium">Check who they are first,</span> for example their face against the ID check. Their number was never proven. The old password stops working, and they are signed out everywhere.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="hero" disabled={busy} onClick={() => void newPassword()}>{busy ? "Please wait…" : "I checked. Set a new password"}</Button>
            <Button variant="outline" disabled={busy} onClick={() => setOpen(undefined)}>Cancel</Button>
          </div>
        </div>
      ) : open === "phone" ? (
        <form className="space-y-2" onSubmit={changePhone}>
          <Label htmlFor="new-phone">New mobile number</Label>
          <PhoneInput id="new-phone" autoFocus country={country} onCountry={setCountry} value={phone} onChange={setPhone} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="hero">Change</Button>
            <Button type="button" variant="outline" onClick={() => setOpen(undefined)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><a href={chat} target="_blank" rel="noopener noreferrer">WhatsApp</a></Button>
          <Button variant="outline" onClick={() => { setPassword(undefined); setOpen("password"); }}>Set a new password</Button>
          <Button variant="outline" onClick={() => setOpen("phone")}>Change mobile number</Button>
        </div>
      )}
    </div>
  );
}
