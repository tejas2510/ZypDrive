import { t } from "@/i18n";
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
    footer: "Only you and our team can open these files. Please don't upload your Aadhaar here: it is checked in the identity check.",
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
export default function DocumentsCard({ userId, onChange, team, heading = true }: { userId: string; onChange: () => void; team?: Call; heading?: boolean }) {
  const words = team ? WORDS.team : WORDS.rider;
  const [saved, setSaved] = useState<Details | null>();
  const [form, setForm] = useState<Partial<Details>>({});
  const [editing, setEditing] = useState(false);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [busy, setBusy] = useState<string>();
  // A file already sent stays out of the way unless they ask to swap it.
  const [replacing, setReplacing] = useState<string>();
  const [shown, setShown] = useState<{ type: string; url: string; is_pdf: boolean }>();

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
      toast({ title: t("{name} uploaded", { name: t(NAMES[type].title) }) });
      setReplacing(undefined);
      setShown(undefined);
      await refresh();
      onChange();
    } catch (err) {
      problem(err);
    }
    setBusy(undefined);
  }

  async function show(type: string) {
    if (shown?.type === type) return setShown(undefined);
    setBusy("see");
    try {
      setShown({ type, ...(await call<{ url: string; is_pdf: boolean }>({ action: "view_upload", type })) });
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
    <Card className={`${heading ? "mt-6" : "mt-2"} p-5 md:p-6 space-y-5`}>
      {heading && <h2 className="font-heading text-xl">{words.title}</h2>}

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
          <dl className="space-y-3">
            {[
              ["Plan", saved.plan === "corporate" ? "Corporate" : "Gig Rider"],
              ["Phone", saved.phone],
              ["Emergency contact", <>{saved.emergency_name}<br />{saved.emergency_phone}</>],
            ].map(([name, value], i) => (
              <div key={i} className="flex items-start justify-between gap-4">
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <Button variant="outline" className="w-full" onClick={() => setEditing(true)}>Change details</Button>

          <ul className="divide-y border-t">
            {needed.map((type) => {
              const doc = docs.find((d) => d.type === type);
              return (
                <li key={type} className="space-y-3 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-medium">{NAMES[type].title}</span>
                    {doc && <KycStatusPill status={PILL[doc.status]} />}
                  </div>
                  {/* The team opens files with "Show documents" instead. */}
                  {doc && !team && (
                    <Button type="button" variant="outline" size="sm" disabled={!!busy} aria-expanded={shown?.type === type} onClick={() => void show(type)}>
                      {shown?.type === type ? "Hide my file" : "See my file"}
                    </Button>
                  )}
                  {shown?.type === type && (
                    <a href={shown.url} target="_blank" rel="noopener noreferrer" className="block font-medium text-primary hover:underline">
                      {shown.is_pdf ? "Open my PDF" : (
                        <img src={shown.url} alt={t("Your file: {name}", { name: t(NAMES[type].title) })} className="max-h-96 w-full rounded-md border bg-muted object-contain" />
                      )}
                    </a>
                  )}
                  {doc?.status === "rejected" && (
                    <p className="text-sm rounded-md bg-destructive/10 p-3">
                      <span className="font-semibold">Reason: </span>{doc.reason}
                    </p>
                  )}
                  {doc?.status === "pending" && replacing !== type && (
                    <p className="text-sm text-muted-foreground">
                      We have your file. Nothing more to do.{" "}
                      <button type="button" className="text-primary hover:underline" onClick={() => setReplacing(type)}>Sent the wrong one?</button>
                    </p>
                  )}
                  {(!doc || doc.status === "rejected" || replacing === type) && (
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
