import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { KycStatusPill } from "@/components/KycStatusPill";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

type Plan = "corporate" | "gig";
type Details = { plan: Plan; phone: string | null; emergency_name: string; emergency_phone: string; address_differs: boolean };
type Doc = { type: string; status: string; reason: string | null };
type Call = <T>(body: { action: string } & Record<string, unknown>) => Promise<T>;

/** Who is filling this in: the rider, or our team for them. */
const WORDS = {
  rider: {
    title: "Your plan and documents",
    plan: "Which plan do you want?",
    corporate: "Corporate: I work at a company",
    gig: "Gig Rider: I do delivery or gig work",
    phone: "Your phone number",
    address: "I live at a different address from the one on my Aadhaar",
    footer: "Only our team can open these files. Please don't upload your Aadhaar here: it is checked in the identity check.",
  },
  team: {
    title: "Fill in for this rider",
    plan: "Which plan do they want?",
    corporate: "Corporate: works at a company",
    gig: "Gig Rider: does delivery or gig work",
    phone: "Rider's phone number",
    address: "They live at a different address from the one on their Aadhaar",
    footer: "Ask the rider before you add their details. Never upload their Aadhaar here: it is checked in the ID check.",
  },
};

const NAMES: Record<string, { title: string; hint: string }> = {
  company_id: { title: "Company ID", hint: "A clear photo of your company ID card." },
  gig_profile: { title: "Delivery app profile", hint: "A screenshot of your profile in your delivery app, showing your name." },
  address_proof: { title: "Current address proof", hint: "A rent agreement or a recent utility bill." },
};
const PILL: Record<string, string> = { approved: "Approved", pending: "In Review", rejected: "Declined" };
const ACCEPT = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAX_BYTES = 10 * 1024 * 1024;

const callAsRider: Call = async <T,>(body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.functions.invoke<T>("documents", { body });
  if (error) {
    const response = (error as { context?: unknown }).context;
    const detail = response instanceof Response && response.status === 400 ? await response.json().catch(() => null) : null;
    throw new Error(detail?.error && detail.error !== "bad_request" ? detail.error : "Something went wrong. Please try again.");
  }
  return data as T;
};

async function loadAsRider(userId: string) {
  const [details, documents] = await Promise.all([
    supabase
      .from("rider_details")
      .select("plan, phone, emergency_name, emergency_phone, address_differs")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("rider_documents").select("type, status, reason").eq("user_id", userId),
  ]);
  if (details.error || documents.error) throw details.error ?? documents.error;
  return { details: details.data as Details | null, documents: documents.data as Doc[] };
}

const problem = (e: unknown) =>
  toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });

/** Riders use this as it is. In /admin, `team` sends everything through the admin server function instead. */
export default function DocumentsCard({ userId, onChange, team }: { userId: string; onChange: () => void; team?: Call }) {
  const words = team ? WORDS.team : WORDS.rider;
  const [saved, setSaved] = useState<Details | null>();
  const [form, setForm] = useState<Partial<Details>>({});
  const [editing, setEditing] = useState(false);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [busy, setBusy] = useState<string>();

  const call = useCallback<Call>((body) => (team ? team({ ...body, user_id: userId }) : callAsRider(body)), [team, userId]);

  const refresh = useCallback(async () => {
    try {
      const { details: row, documents } = team
        ? await call<{ details: Details | null; documents: Doc[] }>({ action: "view_details" })
        : await loadAsRider(userId);
      setSaved(row);
      setForm(row ?? {});
      setEditing(!row?.phone);
      setDocs(documents);
    } catch (e) {
      console.error("documents failed to load", e);
      if (team) problem(e);
    }
  }, [userId, team, call]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("details");
    try {
      await call({ action: "save_details", ...form });
      await refresh();
      onChange();
    } catch (err) {
      problem(err);
    }
    setBusy(undefined);
  }

  async function upload(type: string, file?: File) {
    if (!file) return;
    if (!ACCEPT.includes(file.type)) return problem(new Error("Please choose a JPG, PNG, WebP or PDF file."));
    if (file.size > MAX_BYTES) return problem(new Error("That file is over 10 MB. Please choose a smaller one."));
    setBusy(type);
    try {
      const { path, token } = await call<{ path: string; token: string }>({ action: "start_upload", type });
      const { error } = await supabase.storage
        .from("rider-documents")
        .uploadToSignedUrl(path, token, file, { contentType: file.type });
      if (error) throw new Error("The upload failed. Please check your connection and try again.");
      await call({ action: "finish_upload", type, path });
      toast({ title: `${NAMES[type].title} uploaded` });
      await refresh();
      onChange();
    } catch (err) {
      problem(err);
    }
    setBusy(undefined);
  }

  // Still loading, or the details could not be read.
  if (saved === undefined) return null;

  const needed = saved
    ? [saved.plan === "corporate" ? "company_id" : "gig_profile", ...(saved.address_differs ? ["address_proof"] : [])]
    : [];

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-5">
      <h2 className="font-heading text-xl">{words.title}</h2>

      {editing ? (
        <form className="space-y-5" onSubmit={save}>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{words.plan}</legend>
            <RadioGroup
              required
              value={form.plan ?? ""}
              onValueChange={(plan) => setForm((f) => ({ ...f, plan: plan as Plan }))}
              className="gap-3 pt-1"
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem id="plan-corporate" value="corporate" />
                <Label htmlFor="plan-corporate">{words.corporate}</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="plan-gig" value="gig" />
                <Label htmlFor="plan-gig">{words.gig}</Label>
              </div>
            </RadioGroup>
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor="own-phone">{words.phone}</Label>
            <Input
              id="own-phone"
              type="tel"
              autoComplete="tel"
              required
              minLength={10}
              maxLength={20}
              value={form.phone ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="emergency-name">Emergency contact's name</Label>
              <Input
                id="emergency-name"
                required
                maxLength={100}
                value={form.emergency_name ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, emergency_name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="emergency-phone">Emergency contact's phone</Label>
              <Input
                id="emergency-phone"
                type="tel"
                required
                minLength={10}
                maxLength={20}
                value={form.emergency_phone ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, emergency_phone: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="address-differs"
              checked={form.address_differs ?? false}
              onCheckedChange={(v) => setForm((f) => ({ ...f, address_differs: v === true }))}
            />
            <Label htmlFor="address-differs" className="leading-5">{words.address}</Label>
          </div>
          <div className="flex gap-3">
            <Button type="submit" variant="hero" size="lg" disabled={!form.plan || !!busy}>
              {busy === "details" ? "Saving…" : "Save"}
            </Button>
            {saved?.phone && (
              <Button type="button" variant="outline" size="lg" onClick={() => { setForm(saved); setEditing(false); }}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      ) : saved && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-muted-foreground">Plan</dt>
                <dd className="font-medium">{saved.plan === "corporate" ? "Corporate" : "Gig Rider"}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">{words.phone}</dt>
                <dd className="font-medium">{saved.phone}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Emergency contact</dt>
                <dd className="font-medium">{saved.emergency_name}, {saved.emergency_phone}</dd>
              </div>
            </dl>
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Change</Button>
          </div>

          <ul className="space-y-4">
            {needed.map((type) => {
              const doc = docs.find((d) => d.type === type);
              return (
                <li key={type} className="rounded-lg border p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium">{NAMES[type].title}</span>
                    {doc && <KycStatusPill status={PILL[doc.status]} />}
                  </div>
                  {doc?.status === "rejected" && (
                    <p className="text-sm rounded-md bg-destructive/10 p-3">
                      <span className="font-semibold">Reason: </span>{doc.reason}
                    </p>
                  )}
                  {doc?.status !== "approved" && (
                    <>
                      <Label htmlFor={`file-${type}`} className="text-sm font-normal text-muted-foreground">
                        {NAMES[type].hint} JPG, PNG, WebP or PDF, up to 10 MB.
                      </Label>
                      <Input
                        id={`file-${type}`}
                        type="file"
                        accept={ACCEPT.join(",")}
                        disabled={!!busy}
                        onChange={(e) => {
                          const input = e.target;
                          void upload(type, input.files?.[0]).then(() => { input.value = ""; });
                        }}
                      />
                      {busy === type && <p role="status" className="text-sm text-muted-foreground">Uploading…</p>}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">
            {words.footer}
          </p>
        </>
      )}
    </Card>
  );
}
