import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const fail = (description: string) => toast({ title: "That didn't work", description, variant: "destructive" });

const PASSWORD_PROBLEM: Record<string, string> = {
  current_password_invalid: "Your current password is wrong.",
  current_password_required: "Please enter your current password.",
  same_password: "Please choose a password you are not using now.",
  insufficient_aal: "This account uses an authenticator app. Sign out, then use \"Forgot your password?\" to change it.",
};

/** Change password and delete account. */
export default function AccountSettings({ user }: { user: User }) {
  const navigate = useNavigate();
  // Someone who only ever used Google has no password to type. This is a first guess, until the server answers.
  const [hasPassword, setHasPassword] = useState(user.identities?.some((i) => i.provider === "email") ?? true);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.rpc("has_password").then(({ data, error }) => {
      if (error) console.error("password check failed", error);
      else setHasPassword(data);
    });
  }, []);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (next !== repeat) {
      toast({ title: "Passwords don't match", description: "Please type the same password twice.", variant: "destructive" });
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: next, ...(hasPassword && { current_password: current }) });
    if (error) {
      // They have a password after all, for example set just now on another device.
      if (error.code === "current_password_required") setHasPassword(true);
      fail(PASSWORD_PROBLEM[error.code ?? ""] ?? "Please use at least 8 characters, or try again in a minute.");
    } else {
      // Anyone else signed in to this account is signed out.
      await supabase.auth.signOut({ scope: "others" });
      toast({ title: "Password changed", description: "We signed you out on your other devices." });
      setCurrent("");
      setNext("");
      setRepeat("");
      setHasPassword(true);
    }
    setBusy(false);
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.functions.invoke<{ result: string }>("account", { body: { action: "delete", confirm } });
    setBusy(false);
    if (error || !data) return fail("We couldn't delete your account. Nothing important is lost: please try again in a minute.");
    if (data.result === "has_records") {
      return fail("You have a payment or a scooter with us, so we must keep some records. Please email contact@zypdrive.com.");
    }
    await supabase.auth.signOut({ scope: "local" });
    toast({ title: "Your account is deleted" });
    navigate("/", { replace: true });
  }

  return (
    <Card className="mt-2 divide-y p-5 md:p-6">
      <form className="space-y-4 pb-6" onSubmit={changePassword}>
        <h2 className="font-heading text-xl">{hasPassword ? "Change password" : "Set a password"}</h2>
        <input type="text" autoComplete="username" value={user.email || `+${user.phone}`} readOnly hidden />
        {hasPassword && (
          <div className="space-y-2">
            <Label htmlFor="current-password">Current password</Label>
            <Input id="current-password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="new-password">New password (at least 8 characters)</Label>
          <Input id="new-password" type="password" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="repeat-password">Repeat new password</Label>
          <Input id="repeat-password" type="password" autoComplete="new-password" required minLength={8} value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" disabled={busy}>{hasPassword ? "Change password" : "Set password"}</Button>
      </form>

      <div className="space-y-4 pt-6">
        <h2 className="font-heading text-xl">Delete my account</h2>
        {deleting ? (
          <form className="space-y-3" onSubmit={deleteAccount}>
            <p className="text-sm">
              This deletes your account, your documents and your ID check for good. It cannot be undone.
            </p>
            <Label htmlFor="confirm-delete">Type DELETE to confirm</Label>
            <Input id="confirm-delete" autoComplete="off" autoFocus required pattern="DELETE" title="DELETE" value={confirm} onChange={(e) => setConfirm(e.target.value.toUpperCase())} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="destructive" disabled={busy || confirm !== "DELETE"}>{busy ? "Deleting…" : "Delete for good"}</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => { setDeleting(false); setConfirm(""); }}>Keep my account</Button>
            </div>
          </form>
        ) : (
          <Button variant="outline" onClick={() => setDeleting(true)}>Delete my account</Button>
        )}
      </div>
    </Card>
  );
}
