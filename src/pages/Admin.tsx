import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useLive } from "@/hooks/useLive";
import { DEFAULT_PRICES } from "@/hooks/usePrices";
import { useSession } from "@/hooks/useSession";
import { toast } from "@/hooks/use-toast";
import { call } from "@/components/admin/api";
import Coupons, { type Coupon } from "@/components/admin/Coupons";
import Invoices, { type InvoiceLine } from "@/components/admin/Invoices";
import PaymentSettings, { type PaymentDetails } from "@/components/admin/PaymentSettings";
import RiderPanel from "@/components/admin/RiderPanel";
import NoEmail from "@/components/admin/NoEmail";
import { hasEmail, isSamePerson, login, price, when, type Action, type Rider, type SamePerson } from "@/components/admin/riders";
import RiderStatusPill from "@/components/RiderStatusPill";
import CodeInput from "@/components/CodeInput";
import { kycLabel, KycStatusPill } from "@/components/KycStatusPill";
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
import Rents, { type RentSettings } from "@/components/admin/Rents";
import { dueText, rupees } from "@/lib/payments";
import { prettyPhone } from "@/lib/phone";
import { riderStatus } from "@/lib/riderStatus";
import { isRefunded } from "@/lib/riderSteps";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Overview = {
  riders: Rider[];
  same_person: SamePerson[];
  invoices: InvoiceLine[];
  coupons: Coupon[];
  /** One line for each rider who has a code or paid with it. Missing for a minute after a release. */
  coupon_uses?: { code: string }[];
  changes?: { key: string; n: number }[];
  payment_settings: (PaymentDetails & RentSettings) | null;
  rents: Pick<Rider, "user_id" | "ended_on" | "next_due" | "days_late" | "rent_due" | "monthly" | "reminded_at">[];
  messages: { id: string; name: string; email: string; phone: string | null; message: string; created_at: string }[];
  /** US dollars left for ID checks. Missing or null when Didit could not be reached. */
  didit_balance?: number | null;
  cashfree: "off" | "test" | "live";
  log: { id: number; admin_email: string; action: string; target: string | null; value: string | null; created_at: string }[];
};

// Didit's list price for licence, Aadhaar, selfie, face match and device check.
const DIDIT_CHECK_PRICE = 0.48;

const documents = (r: Rider) => ({ missing: "Not uploaded", pending: "To check", rejected: "Rejected", approved: "Approved" }[r.documents_status] ?? r.documents_status);
const payment = (r: Rider) =>
  r.payment_blocked ? "Blocked" : r.payment_claimed ? "Confirm payment" : r.rent_due && (r.days_late ?? 0) > 0 ? "Rent late" : isRefunded(r) ? "Refunded" : r.first_paid ? "Paid" : r.can_pay ? "Ready to pay" : "Not ready";

/** What the riders list can be filtered by. The same words as in its columns. */
const FILTERS: Record<string, (r: Rider) => string> = {
  Status: (r) => riderStatus(r).label,
  "ID check": (r) => kycLabel(r.kyc_status ?? "Not Started"),
  Documents: documents,
  Payment: payment,
};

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
            <CodeInput id="totp" value={code} onChange={setCode} />
          </div>
          <Button type="submit" variant="hero">Continue</Button>
        </form>
      )}
      {problem && <p role="alert" className="text-sm rounded-md bg-destructive/10 p-3">{problem}</p>}
    </Card>
  );
}

export default function Admin() {
  const { user, loading } = useSession();
  const navigate = useNavigate();
  const [data, setData] = useState<Overview>();
  const [gate, setGate] = useState<string>();
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string>();
  const [confirm, setConfirm] = useState<{ text: string; body: Action; done: string }>();
  const userId = user?.id;

  useEffect(() => {
    if (!loading && !userId) navigate("/login?next=/admin", { replace: true });
  }, [loading, userId, navigate]);

  const load = useCallback(async () => {
    try {
      const next = await call<Overview>({ action: "overview" });
      const rents = new Map(next.rents.map((r) => [r.user_id, r]));
      const versions = new Map(next.changes?.map((c) => [c.key, c.n]));
      setData({ ...next, riders: next.riders.map((r) => ({ ...r, ...rents.get(r.user_id), version: versions.get(r.user_id) })) });
      setGate(undefined);
    } catch (e) {
      setGate((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (userId) void load();
  }, [userId, load]);

  // What riders, Cashfree or another admin do shows up without a refresh.
  useLive(!!data, () => void load(), true);

  async function run(body: Action, done: string) {
    try {
      await call(body);
      toast({ title: done });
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

  // Without spaces, so a phone number is found however it is typed.
  const plain = (text: string) => text.toLowerCase().replace(/\s/g, "");
  const q = plain(search);
  const waiting = (r: Rider) => riderStatus(r).color === "orange";
  // Riders waiting for our team come first, and those who have paid before the rest.
  const urgency = (r: Rider) => (waiting(r) ? (r.first_paid || r.payment_claimed ? 2 : 1) : 0);
  const riders = [...data.riders].sort((a, b) => urgency(b) - urgency(a)).filter((r) =>
    [r.login_email, r.phone ?? "", r.coupon_code ?? ""].some((text) => plain(text).includes(q)) &&
    Object.entries(filters).every(([name, value]) => FILTERS[name](r) === value));
  const rider = data.riders.find((r) => r.user_id === openId);
  const pay = data.payment_settings;
  const late = data.rents.filter((r) => (r.days_late ?? 0) > 0).length;
  const used: Record<string, number> = {};
  for (const { code } of data.coupon_uses ?? []) used[code] = (used[code] ?? 0) + 1;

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
          <TabsTrigger value="rent">Rent{late > 0 && ` (${late} late)`}</TabsTrigger>
          <TabsTrigger value="coupons">Promo codes ({data.coupons.length})</TabsTrigger>
          <TabsTrigger value="invoices">Invoices ({data.invoices.length})</TabsTrigger>
          <TabsTrigger value="pay">Prices and payment</TabsTrigger>
          <TabsTrigger value="messages">Messages ({data.messages.length})</TabsTrigger>
          <TabsTrigger value="log">Admin log</TabsTrigger>
        </TabsList>

        <TabsContent value="riders" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Search riders"
              placeholder="Search by email, phone or promo code"
              className="max-w-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {Object.entries(FILTERS).map(([name, read]) => (
              <Select
                key={name}
                value={filters[name] ?? "any"}
                onValueChange={(value) => setFilters(({ [name]: _, ...rest }) => (value === "any" ? rest : { ...rest, [name]: value }))}
              >
                <SelectTrigger className="w-auto gap-2" aria-label={name}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">{name}: any</SelectItem>
                  {/* The chosen one stays listed even when no rider has it any more. */}
                  {[...new Set([...data.riders.map(read), ...(filters[name] ? [filters[name]] : [])])].sort().map((value) => <SelectItem key={value} value={value}>{name}: {value}</SelectItem>)}
                </SelectContent>
              </Select>
            ))}
            {(q || Object.keys(filters).length > 0) && (
              <>
                <Button variant="ghost" onClick={() => { setSearch(""); setFilters({}); }}>Clear</Button>
                <span role="status" className="text-sm text-muted-foreground">{riders.length} of {data.riders.length} riders</span>
              </>
            )}
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rider</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>ID check</TableHead>
                <TableHead>Documents</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {riders.map((r) => (
                <TableRow key={r.user_id}>
                  <TableCell>
                    {login(r)}{!hasEmail(r) && <NoEmail />}
                    {r.login_blocked && <span className="ml-2 text-xs text-destructive">Login blocked</span>}
                    {data.same_person.filter((m) => m.user_id === r.user_id && isSamePerson(m)).map((m) => (
                      <div key={m.other_id} className="text-xs text-destructive">Same person as {prettyPhone(m.other_email)}</div>
                    ))}
                  </TableCell>
                  <TableCell><RiderStatusPill rider={r} /></TableCell>
                  <TableCell>
                    <KycStatusPill status={r.kyc_status ?? "Not Started"} />
                    {r.kyc_status === "Approved" && !r.has_licence && <div className="mt-1 text-xs text-muted-foreground">No licence, low-speed only</div>}
                  </TableCell>
                  <TableCell>{documents(r)}</TableCell>
                  <TableCell>
                    <span className={["Blocked", "Rent late"].includes(payment(r)) ? "text-destructive" : undefined}>
                      {payment(r) === "Rent late" ? `${rupees(r.rent_due!)} ${dueText(r.days_late!)}` : payment(r)}
                    </span>
                    {r.first_month !== null && <div className="text-xs text-muted-foreground">{price(r)}</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{when(r.last_sign_in_at)}</TableCell>
                  <TableCell><Button variant="outline" size="sm" onClick={() => setOpenId(r.user_id)}>Open</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="rent">
          {/* The server lists the latest payers first. */}
          <Rents riders={data.rents.flatMap((t) => data.riders.find((r) => r.user_id === t.user_id) ?? [])} settings={pay} open={setOpenId} onChange={load} />
        </TabsContent>

        <TabsContent value="coupons">
          <Coupons coupons={data.coupons} used={used} emails={data.riders.map((r) => r.login_email)} monthly={pay?.monthly_price ?? DEFAULT_PRICES.monthly} fee={pay?.onboarding_fee ?? DEFAULT_PRICES.fee} onChange={load} />
        </TabsContent>

        <TabsContent value="invoices">
          <Invoices invoices={data.invoices} ready={!!pay?.business_name && !!pay.business_address && (!pay.gst_on || !!pay.gstin)} />
        </TabsContent>

        <TabsContent value="pay">
          <PaymentSettings details={data.payment_settings} cashfree={data.cashfree} onChange={load} />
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
          <DialogContent className="flex h-[90vh] max-h-[54rem] max-w-2xl flex-col gap-0 p-0">
            <RiderPanel
              key={rider.user_id}
              rider={rider}
              matches={data.same_person.filter((m) => m.user_id === rider.user_id)}
              knows={(id) => data.riders.some((r) => r.user_id === id)}
              open={setOpenId}
              run={run}
              ask={setConfirm}
              load={load}
            />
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
