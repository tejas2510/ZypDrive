import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Mail } from "lucide-react";
import { t } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import CodeInput from "@/components/CodeInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function problem(code?: string) {
  if (code === "email_exists") return "Another account already uses that email. Please use a different one.";
  if (code === "otp_expired") return "That code is wrong or too old. Check the newest email, or tap 'Send a new code'.";
  if (code?.startsWith("over_")) return "Too many attempts. Please wait a minute and try again.";
  if (code === "email_address_invalid" || code === "validation_failed") return "Please check the email address.";
  return "Something went wrong. Please try again in a minute.";
}

const BUTTON = "w-full bg-[#4A3200] text-white hover:bg-[#5F4100]";

/** Asks a rider who signed up with a mobile number for an email. It cannot be closed, and goes away once the email is verified. */
export default function EmailBar({ user }: { user: User }) {
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState(user.new_email ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  if (user.email) return null;
  const waiting = !adding && user.new_email;

  const fail = (error: { code?: string }) => toast({ title: "That didn't work", description: problem(error.code), variant: "destructive" });

  async function send(to: string) {
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ email: to.trim() });
    setBusy(false);
    if (error) return fail(error);
    setAdding(false);
    setCode("");
    toast({ title: "Code sent", description: "Check your email. It can take a minute to arrive." });
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: user.new_email!, token: code, type: "email_change" });
    setBusy(false);
    if (error) return fail(error);
    toast({ title: "Email verified", description: "Your bills and rent reminders will come there." });
  }

  return (
    <section aria-label="Your email" className="mb-6 space-y-3 rounded-lg bg-[#FFE27A] p-4 text-[#4A3200]">
      <div className="flex gap-3">
        <Mail aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0">
          <h2 className="font-semibold">{waiting ? "Please verify your email" : "Add your email"}</h2>
          <p className="break-words text-sm">
            {waiting ? t("Enter the code we sent to {email}", { email: user.new_email! }) : "Get your bills and rent reminders there."}
          </p>
        </div>
      </div>
      {waiting ? (
        <form className="space-y-3" onSubmit={verify}>
          <Label htmlFor="email-code" className="sr-only">Verification code</Label>
          <div className="text-foreground [&_.border]:bg-background"><CodeInput id="email-code" value={code} onChange={setCode} autoFocus={false} /></div>
          <Button type="submit" className={BUTTON} disabled={busy}>{busy ? "Please wait…" : "Verify"}</Button>
          <div className="flex flex-wrap justify-center gap-x-5 text-sm font-medium">
            <button type="button" className="py-1 underline" disabled={busy} onClick={() => void send(user.new_email!)}>Send a new code</button>
            <button type="button" className="py-1 underline" disabled={busy} onClick={() => { setEmail(user.new_email!); setAdding(true); }}>Change email</button>
          </div>
        </form>
      ) : adding ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void send(email); }}>
          <Label htmlFor="add-email" className="sr-only">Your email</Label>
          <Input id="add-email" type="email" autoComplete="email" autoFocus required placeholder="Your email" className="text-foreground" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" className={BUTTON} disabled={busy}>{busy ? "Please wait…" : "Send code"}</Button>
        </form>
      ) : (
        <Button type="button" className={BUTTON} onClick={() => setAdding(true)}>Add email</Button>
      )}
    </section>
  );
}
