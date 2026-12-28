import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { toast } from "@/hooks/use-toast";
import { call } from "@/components/admin/api";
import Coupons, { type Coupon } from "@/components/admin/Coupons";
import Handover from "@/components/admin/Handover";
import PaymentSettings, { type PaymentDetails } from "@/components/admin/PaymentSettings";
import Payments from "@/components/admin/Payments";
import RiderFiles from "@/components/admin/RiderFiles";
import DocumentsCard from "@/components/DocumentsCard";
import RiderStatusPill from "@/components/RiderStatusPill";
import KycReport, { type KycResult } from "@/components/KycReport";
import { KycStatusPill } from "@/components/KycStatusPill";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { rupees } from "@/lib/payments";
import { riderStatus } from "@/lib/riderStatus";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type Rider = {
  user_id: string;
  login_email: string;
  signed_up_at: string;
  last_sign_in_at: string | null;
  login_blocked: boolean;
  kyc_status: string | null;
  kyc_reason: string | null;
  work_email: string | null;
  work_email_status: string | null;
  reverify_by: string | null;
  can_pay: boolean;
  first_paid: boolean;
  payment_claimed: boolean;
  started_on: string | null;
  paid_total: number;
  payment_blocked: boolean;
  decision: string | null;
  decision_reason: string | null;
  handover_note: string | null;
  first_month: number | null;
  first_gst: number | null;
  later_gst: number | null;
  first_due: number | null;
  later_months: number | null;
  deposit: number | null;
  coupon_code: string | null;
  plan: string | null;
  phone: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  documents_status: string;
};
type RiderDocument = {
  type: string;
  path: string;
  status: string;
  reason: string | null;
  uploaded_at: string;
  url: string | null;
  is_pdf: boolean;
};
/** Another account Didit matched to this rider. face_percent is null when the faces were not matched. */
type SamePerson = {
  user_id: string;
  other_id: string;
  other_email: string;
  same_id: boolean;
  face_percent: number | null;
  same_device: boolean;
};
type Overview = {
  riders: Rider[];
  same_person: SamePerson[];
  coupons: Coupon[];
  payment_settings: PaymentDetails | null;
  companies: { domain: string; status: string; created_at: string }[];
  messages: { id: string; name: string; email: string; phone: string | null; message: string; created_at: string }[];
  /** US dollars left for ID checks. Missing or null when Didit could not be reached. */
  didit_balance?: number | null;
  log: { id: number; admin_email: string; action: string; target: string | null; value: string | null; created_at: string }[];
};
type Action = {
  action: string;
  user_id?: string;
  domain?: string;
  value?: string | boolean;
  type?: string;
  path?: string;
  reason?: string;
};

// Didit's list price for licence, Aadhaar, selfie, face match and device check.
const DIDIT_CHECK_PRICE = 0.48;

const COMPANY_ORDER = ["pending", "approved", "blocked"];
const PLAN_NAMES: Record<string, string> = { corporate: "Corporate", gig: "Gig Rider" };
const DOCUMENT_NAMES: Record<string, string> = {
  company_id: "Company ID",
  gig_profile: "Delivery app profile",
  address_proof: "Current address proof",
};

const price = (r: Rider) => {
  const first = (r.first_month ?? 0) + (r.first_gst ?? 0);
  const later = (r.later_months ?? 0) + (r.later_gst ?? 0);
  return (first === later ? `${rupees(first)} a month` : `${rupees(first)} first month, then ${rupees(later)}`) + (r.later_gst ? " with GST" : "");
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";

/** Second login step. Shown only to admins, and the server refuses admin requests without it. */
function TwoStep({ onDone }: { onDone: () => void }) {
  const [factorId, setFactorId] = useState<string>();
  const [setup, setSetup] = useState<{ qr: string; secret: string }>();
  const [ready, setReady] = useState(false);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (error) setProblem(error.message);
      setFactorId(data?.totp[0]?.id);
      setReady(true);
    });
  }, []);

  async function enroll() {
    // Clear any setup that was started but never finished.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const f of existing?.all ?? []) {
      if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp" });
    if (error) return setProblem(error.message);
    setFactorId(data.id);
    setSetup({ qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setProblem(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factorId!, code });
    if (error) return setProblem("That code didn't work. Please try the newest one.");
    onDone();
  }

  if (!ready) return null;

  return (
    <Card className="mx-auto mt-16 max-w-md p-6 space-y-4">
      <h1 className="font-heading text-2xl">Admin sign-in</h1>
      {!factorId ? (
        <>
          <p className="text-sm text-muted-foreground">
            Admins need a code from an authenticator app, such as Google Authenticator, as well as a password.
          </p>
          <Button variant="hero" onClick={() => void enroll()}>Set up authenticator app</Button>
        </>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          {setup && (
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>Scan this with your authenticator app, then enter the 6-digit code it shows.</p>
              <img src={setup.qr} alt="QR code for your authenticator app" className="h-44 w-44 bg-white p-2 rounded-md" />
              <p className="break-all">Can't scan? Enter this key: <code>{setup.secret}</code></p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="totp">Code from your authenticator app</Label>
            <Input
              id="totp"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </div>
          <Button type="submit" variant="hero">Continue</Button>
        </form>
      )}
      {problem && <p role="alert" className="text-sm rounded-md bg-destructive/10 p-3">{problem}</p>}
    </Card>
  );
}

// A shared phone alone can be a family or a friend.
const isSamePerson = (m: SamePerson) => m.same_id || m.face_percent !== null;

export default function Admin() {
  const { user, loading } = useSession();
  const navigate = useNavigate();
  const [data, setData] = useState<Overview>();
  const [gate, setGate] = useState<string>();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string>();
  // Kept with its rider's id, so a slow reply can never show under someone else.
  const [kyc, setKyc] = useState<{ user_id: string; result: KycResult | null }>();
  const [kycLoading, setKycLoading] = useState(false);
  const [docs, setDocs] = useState<{ user_id: string; items: RiderDocument[] }>();
  const [rejecting, setRejecting] = useState<RiderDocument>();
  const [why, setWhy] = useState("");
  const [refusing, setRefusing] = useState(false);
  const [filling, setFilling] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [confirm, setConfirm] = useState<{ text: string; body: Action; done: string }>();
  const userId = user?.id;

  useEffect(() => {
    if (!loading && !userId) navigate("/login?next=/admin", { replace: true });
  }, [loading, userId, navigate]);

  const load = useCallback(async () => {
    try {
      setData(await call<Overview>({ action: "overview" }));
      setGate(undefined);
    } catch (e) {
      setGate((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (userId) void load();
  }, [userId, load]);

  async function run(body: Action, done: string) {
    try {
      await call(body);
      toast({ title: done });
    } catch (e) {
      toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });
    }
    await load();
  }

  async function showKyc(user_id: string) {
    setKycLoading(true);
    try {
      const { kyc: result } = await call<{ kyc: KycResult | null }>({ action: "view_kyc", user_id });
      setKyc({ user_id, result });
    } catch (e) {
      toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });
    }
    setKycLoading(false);
  }

  async function showDocuments(user_id: string) {
    try {
      const { documents } = await call<{ documents: RiderDocument[] }>({ action: "view_documents", user_id });
      setDocs({ user_id, items: documents });
    } catch (e) {
      toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });
    }
  }

  async function review(user_id: string, d: RiderDocument, value: "approved" | "rejected", reason?: string) {
    await run(
      { action: "review_document", user_id, type: d.type, path: d.path, value, reason },
      value === "approved" ? "Document approved" : "Document rejected, and the rider was emailed",
    );
    setRejecting(undefined);
    await showDocuments(user_id);
  }

  function openRider(r: Rider) {
    setKyc(undefined);
    setDocs(undefined);
    setRejecting(undefined);
    setRefusing(false);
    setFilling(false);
    setNewEmail(r.login_email);
    setOpenId(r.user_id);
  }

  async function decide(r: Rider, value: "approved" | "rejected", reason?: string) {
    try {
      const { emailed } = await call<{ emailed: boolean }>({ action: "set_decision", user_id: r.user_id, value, reason });
      toast(
        emailed
          ? { title: `Rider ${value}, and emailed` }
          : { title: `Rider ${value}, but the email did not go out`, description: "Please contact them yourself.", variant: "destructive" },
      );
      setRefusing(false);
    } catch (e) {
      toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });
    }
    await load();
  }

  if (gate === "mfa_required") return <TwoStep onDone={() => void load()} />;
  if (gate && !data) {
    return (
      <Card className="mx-auto mt-16 max-w-md p-6 space-y-4">
        <h1 className="font-heading text-2xl">Admin</h1>
        <p className="text-sm">
          {gate === "forbidden" ? `${user?.email} is not an admin account.` : `Could not load the admin page: ${gate}`}
        </p>
        <Button variant="outline" onClick={() => navigate("/")}>Go to the website</Button>
      </Card>
    );
  }
  if (!data) return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;

  const q = search.trim().toLowerCase();
  const waiting = (r: Rider) => riderStatus(r).color === "orange";
  // Riders waiting for our team come first, and those who have paid before the rest.
  const urgency = (r: Rider) => (waiting(r) ? (r.first_paid || r.payment_claimed ? 2 : 1) : 0);
  const riders = [...data.riders].sort((a, b) => urgency(b) - urgency(a)).filter((r) => `${r.login_email} ${r.work_email ?? ""} ${r.phone ?? ""}`.toLowerCase().includes(q));
  const companies = [...data.companies].sort((a, b) => COMPANY_ORDER.indexOf(a.status) - COMPANY_ORDER.indexOf(b.status));
  const pending = companies.filter((c) => c.status === "pending").length;
  const rider = data.riders.find((r) => r.user_id === openId);
  const matches = data.same_person.filter((m) => m.user_id === openId);
  const unfinished = rider
    ? [
        rider.kyc_status !== "Approved" && "the ID check",
        rider.documents_status !== "approved" && "approved documents",
        rider.plan !== "gig" && rider.work_email_status !== "approved" && "an approved work email",
        !rider.first_paid && "the first payment",
      ].filter(Boolean)
    : [];
  const used: Record<string, number> = {};
  for (const r of data.riders) if (r.coupon_code) used[r.coupon_code] = (used[r.coupon_code] ?? 0) + 1;
  const report = kyc && kyc.user_id === openId ? kyc.result : undefined;
  const riderDocs = docs && docs.user_id === openId ? docs.items : undefined;

  return (
    <main className="container mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-3xl">Zypdrive admin</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void load()}>Refresh</Button>
          <Button variant="outline" onClick={() => void supabase.auth.signOut()}>Sign out</Button>
        </div>
      </div>

      {typeof data.didit_balance === "number" && (
        <p
          className={`rounded-md p-3 text-sm ${data.didit_balance < DIDIT_CHECK_PRICE * 5 ? "bg-destructive/10" : "bg-muted"}`}
        >
          ID checks: ${data.didit_balance.toFixed(2)} of Didit credit left, enough for about{" "}
          {Math.floor(data.didit_balance / DIDIT_CHECK_PRICE)} more riders.
          {data.didit_balance < DIDIT_CHECK_PRICE * 5 && " New checks stop when it runs out."}
        </p>
      )}

      <Tabs defaultValue="riders">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="riders">Riders ({data.riders.length}{data.riders.some(waiting) && `, ${data.riders.filter(waiting).length} to check`})</TabsTrigger>
          <TabsTrigger value="companies">Companies{pending > 0 && ` (${pending} to check)`}</TabsTrigger>
          <TabsTrigger value="coupons">Promo codes ({data.coupons.length})</TabsTrigger>
          <TabsTrigger value="pay">Payment details</TabsTrigger>
          <TabsTrigger value="messages">Messages ({data.messages.length})</TabsTrigger>
          <TabsTrigger value="log">Admin log</TabsTrigger>
        </TabsList>

        <TabsContent value="riders" className="space-y-4">
          <Input
            aria-label="Search riders"
            placeholder="Search by email or phone"
            className="max-w-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Login email</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>ID check</TableHead>
                <TableHead>Documents</TableHead>
                <TableHead>Work email</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {riders.map((r) => (
                <TableRow key={r.user_id}>
                  <TableCell>
                    {r.login_email}
                    {r.login_blocked && <span className="ml-2 text-xs text-destructive">Login blocked</span>}
                    {r.plan && <div className="text-xs text-muted-foreground">{PLAN_NAMES[r.plan]}</div>}
                    {data.same_person.filter((m) => m.user_id === r.user_id && isSamePerson(m)).map((m) => (
                      <div key={m.other_id} className="text-xs text-destructive">Same person as {m.other_email}</div>
                    ))}
                  </TableCell>
                  <TableCell><RiderStatusPill rider={r} /></TableCell>
                  <TableCell><KycStatusPill status={r.kyc_status ?? "Not Started"} /></TableCell>
                  <TableCell>{{ missing: "Not uploaded", pending: "To check", rejected: "Rejected", approved: "Approved" }[r.documents_status]}</TableCell>
                  <TableCell>
                    {r.work_email ?? "—"}
                    {r.work_email && <div className="text-xs text-muted-foreground">{r.work_email_status}</div>}
                  </TableCell>
                  <TableCell>
                    {r.payment_blocked ? <span className="text-destructive">Blocked</span> : r.first_paid ? "Paid" : r.payment_claimed ? "Confirm payment" : r.can_pay ? "Ready to pay" : "Not ready"}
                    {r.first_month !== null && <div className="text-xs text-muted-foreground">{price(r)}</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{when(r.last_sign_in_at)}</TableCell>
                  <TableCell><Button variant="outline" size="sm" onClick={() => openRider(r)}>Open</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="companies">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Company domain</TableHead><TableHead>Added</TableHead><TableHead>Status</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {companies.map((c) => (
                <TableRow key={c.domain}>
                  <TableCell>{c.domain}</TableCell>
                  <TableCell>{when(c.created_at)}</TableCell>
                  <TableCell>
                    <Select
                      value={c.status}
                      onValueChange={(value) =>
                        void run({ action: "set_company", domain: c.domain, value }, `${c.domain} is now ${value}`)
                      }
                    >
                      <SelectTrigger className="w-36" aria-label={`Status of ${c.domain}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {COMPANY_ORDER.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="coupons">
          <Coupons coupons={data.coupons} used={used} onChange={load} />
        </TabsContent>

        <TabsContent value="pay">
          <PaymentSettings details={data.payment_settings} onChange={load} />
        </TabsContent>

        <TabsContent value="messages" className="space-y-3">
          {data.messages.length === 0 && <p className="text-sm text-muted-foreground">No messages yet.</p>}
          {data.messages.map((m) => (
            <Card key={m.id} className="p-4 text-sm space-y-1">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium">{m.name}</span>
                <span className="text-muted-foreground">{when(m.created_at)}</span>
              </div>
              <div className="text-muted-foreground">{[m.email, m.phone].filter(Boolean).join(" · ")}</div>
              <p className="whitespace-pre-wrap break-words">{m.message}</p>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="log">
          <Table>
            <TableHeader>
              <TableRow><TableHead>When</TableHead><TableHead>Admin</TableHead><TableHead>Action</TableHead><TableHead>On</TableHead><TableHead>Set to</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {data.log.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="whitespace-nowrap">{when(l.created_at)}</TableCell>
                  <TableCell>{l.admin_email}</TableCell>
                  <TableCell>{l.action}</TableCell>
                  <TableCell>{l.target}</TableCell>
                  <TableCell>{l.value}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>
      </Tabs>

      <Dialog open={!!rider} onOpenChange={(open) => !open && setOpenId(undefined)}>
        {rider && (
          <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="break-all">{rider.login_email}</DialogTitle>
              <div><RiderStatusPill rider={rider} /></div>
              <DialogDescription>
                Joined {when(rider.signed_up_at)}. Last sign-in {when(rider.last_sign_in_at)}.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 text-sm">
              {matches.length > 0 && (
                <div className={`space-y-1 rounded-md p-3 ${matches.some(isSamePerson) ? "bg-destructive/10" : "bg-muted"}`}>
                  <div className="font-semibold">
                    {matches.some(isSamePerson) ? "Other accounts linked to this person" : "Another account used the same phone or computer"}
                  </div>
                  <ul className="space-y-1">
                    {matches.map((m) => {
                      const other = data.riders.find((r) => r.user_id === m.other_id);
                      return (
                        <li key={m.other_id} className="break-words">
                          {other ? (
                            <button type="button" className="font-medium text-primary hover:underline" onClick={() => openRider(other)}>{m.other_email}</button>
                          ) : (
                            <span className="font-medium">{m.other_email}</span>
                          )}
                          : {[m.same_id && "same ID document", m.face_percent !== null && `same face (${m.face_percent}% alike)`, m.same_device && "same phone or computer"].filter(Boolean).join(", ")}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="kyc-status">ID check</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={rider.kyc_status ?? "Not Started"}
                    onValueChange={(value) =>
                      setConfirm({
                        text: `Set the ID check for ${rider.login_email} to "${value}"? This overrides Didit's result.`,
                        body: { action: "set_kyc", user_id: rider.user_id, value },
                        done: "ID check updated",
                      })
                    }
                  >
                    <SelectTrigger id="kyc-status" className="w-44"><SelectValue placeholder={rider.kyc_status} /></SelectTrigger>
                    <SelectContent>
                      {[...new Set(["Not Started", "In Review", "Approved", "Declined", rider.kyc_status ?? "Not Started"])].map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" disabled={kycLoading} onClick={() => void showKyc(rider.user_id)}>
                    {kycLoading ? "Loading…" : "Show ID check details"}
                  </Button>
                </div>
                {rider.kyc_reason && <p className="text-muted-foreground">{rider.kyc_reason}</p>}
                {report === null && <p className="text-muted-foreground">This rider has not started the ID check.</p>}
                {report && <KycReport result={report} />}
              </div>

              <div className="space-y-3">
                <div className="font-medium">Plan and documents</div>
                <p className="text-muted-foreground">
                  {rider.plan
                    ? `${PLAN_NAMES[rider.plan]}. Phone: ${rider.phone ?? "not given"}. Emergency contact: ${rider.emergency_name}, ${rider.emergency_phone}`
                    : "The rider has not chosen a plan yet."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => void showDocuments(rider.user_id)}>Show documents</Button>
                  <Button variant="outline" aria-expanded={filling} onClick={() => setFilling(!filling)}>
                    {filling ? "Close the form" : "Fill in for this rider"}
                  </Button>
                </div>
                {filling && (
                  <DocumentsCard
                    key={rider.user_id}
                    userId={rider.user_id}
                    team={call}
                    onChange={() => {
                      void load();
                      void showDocuments(rider.user_id);
                    }}
                  />
                )}
                {riderDocs?.length === 0 && <p className="text-muted-foreground">Nothing uploaded yet.</p>}
                {riderDocs?.map((d) => (
                  <section key={d.path} className="space-y-3 rounded-lg border p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="font-semibold">{DOCUMENT_NAMES[d.type]}</h3>
                      <span className="text-xs text-muted-foreground">{d.status}, uploaded {when(d.uploaded_at)}</span>
                    </div>
                    {d.url ? (
                      <a href={d.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                        {d.is_pdf ? "Open PDF" : (
                          <img src={d.url} alt={DOCUMENT_NAMES[d.type]} className="max-h-72 rounded-md border bg-muted object-contain" />
                        )}
                      </a>
                    ) : <p>The file could not be opened.</p>}
                    {d.reason && <p className="text-muted-foreground">Reason given: {d.reason}</p>}
                    {rejecting?.path === d.path ? (
                      <form
                        className="flex flex-wrap gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void review(rider.user_id, d, "rejected", why);
                        }}
                      >
                        <Input
                          aria-label="Reason for rejecting"
                          placeholder="Reason, sent to the rider"
                          className="min-w-52 flex-1"
                          autoFocus
                          required
                          maxLength={300}
                          value={why}
                          onChange={(e) => setWhy(e.target.value)}
                        />
                        <Button type="submit" variant="outline">Reject and email rider</Button>
                      </form>
                    ) : (
                      <div className="flex gap-2">
                        {d.status !== "approved" && (
                          <Button variant="outline" onClick={() => void review(rider.user_id, d, "approved")}>Approve</Button>
                        )}
                        {d.status !== "rejected" && (
                          <Button variant="outline" onClick={() => { setWhy(""); setRefusing(false); setRejecting(d); }}>Reject</Button>
                        )}
                      </div>
                    )}
                  </section>
                ))}
              </div>

              <div>
                <div className="font-medium">Work email</div>
                <p className="text-muted-foreground break-all">
                  {rider.work_email
                    ? `${rider.work_email} (${rider.work_email_status}), confirm again by ${when(rider.reverify_by)}`
                    : "Not confirmed"}
                </p>
              </div>

              <div className="space-y-3 rounded-lg border p-4">
                <div>
                  <div className="font-medium">
                    Our check: {{ approved: "approved", rejected: "rejected" }[rider.decision ?? ""] ?? "not decided yet"}
                  </div>
                  <p className="whitespace-pre-wrap break-words text-muted-foreground">
                    {rider.first_month !== null && `${price(rider)}, plus ${rupees(rider.deposit)} deposit${rider.coupon_code ? `, code ${rider.coupon_code}` : ""}. `}
                    {rider.first_paid ? "First payment received. " : rider.can_pay ? "Ready to pay. " : "Cannot pay yet. "}
                    {rider.decision === "rejected"
                      ? `Reason given: ${rider.decision_reason}. ${rider.paid_total > 0 ? `Refund them ${rupees(rider.paid_total)}, then record it below.` : "Nothing to refund."}`
                      : unfinished.length > 0 && `Still missing: ${unfinished.join(", ")}.`}
                  </p>
                </div>
                {refusing ? (
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void decide(rider, "rejected", why);
                    }}
                  >
                    <Label htmlFor="reject-comments">Comments for the rider</Label>
                    <Textarea
                      id="reject-comments"
                      placeholder="Why you are rejecting them. They get this by email and see it on their account."
                      rows={4}
                      autoFocus
                      required
                      maxLength={2000}
                      value={why}
                      onChange={(e) => setWhy(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" variant="outline">Reject and email rider</Button>
                      <Button type="button" variant="outline" onClick={() => setRefusing(false)}>Cancel</Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {rider.decision !== "approved" && (
                      <Button
                        variant="outline"
                        disabled={unfinished.length > 0}
                        onClick={() => void decide(rider, "approved")}
                      >
                        Approve and email rider
                      </Button>
                    )}
                    {rider.decision !== "rejected" && (
                      <Button variant="outline" onClick={() => { setWhy(""); setRejecting(undefined); setRefusing(true); }}>Reject rider</Button>
                    )}
                  </div>
                )}
                {rider.decision === "approved" && (
                  <div className="space-y-2">
                    <Label htmlFor="started-on">Subscription starts on</Label>
                    <Input
                      id="started-on"
                      type="date"
                      className="w-44"
                      key={rider.started_on}
                      defaultValue={rider.started_on ?? ""}
                      onBlur={(e) => {
                        const value = e.target.value;
                        if (value && value !== rider.started_on) void run({ action: "set_started_on", user_id: rider.user_id, value }, "Start date changed");
                      }}
                    />
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Switch
                    id="block-payment"
                    checked={rider.payment_blocked}
                    onCheckedChange={(value) =>
                      void run({ action: "set_payment_blocked", user_id: rider.user_id, value }, value ? "Payment blocked" : "Payment allowed again")
                    }
                  />
                  <Label htmlFor="block-payment">Stop this rider from paying</Label>
                </div>
              </div>

              <Payments
                key={`payments-${rider.user_id}`}
                userId={rider.user_id}
                due={rider.first_due}
                paid={rider.paid_total}
                firstPaid={rider.first_paid}
                onChange={load}
              />

              <Handover key={rider.user_id} userId={rider.user_id} note={rider.handover_note} onSaved={load} />

              <RiderFiles key={`files-${rider.user_id}`} userId={rider.user_id} />

              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setConfirm({
                    text: `Change the login email from ${rider.login_email} to ${newEmail}? They must use the new one from now on.`,
                    body: { action: "set_email", user_id: rider.user_id, value: newEmail },
                    done: "Login email changed",
                  });
                }}
              >
                <Label htmlFor="new-email">Login email</Label>
                <div className="flex gap-2">
                  <Input id="new-email" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
                  <Button type="submit" variant="outline" disabled={newEmail.trim() === rider.login_email}>Change</Button>
                </div>
              </form>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    setConfirm({
                      text: `Email a password reset link to ${rider.login_email}?`,
                      body: { action: "reset_password", user_id: rider.user_id },
                      done: "Reset link sent",
                    })
                  }
                >
                  Send password reset
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    setConfirm({
                      text: rider.login_blocked
                        ? `Let ${rider.login_email} sign in again?`
                        : `Stop ${rider.login_email} from signing in? You can undo this here.`,
                      body: { action: "set_blocked", user_id: rider.user_id, value: !rider.login_blocked },
                      done: rider.login_blocked ? "Login unblocked" : "Login blocked",
                    })
                  }
                >
                  {rider.login_blocked ? "Unblock login" : "Block login"}
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>

      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">{confirm?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirm && void run(confirm.body, confirm.done)}>Yes, do it</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
