import { useEffect, useState } from "react";
import { Check, ChevronRight, Circle, Clock, X } from "lucide-react";
import { call } from "@/components/admin/api";
import Delivery from "@/components/admin/Delivery";
import Handover from "@/components/admin/Handover";
import MobileLogin from "@/components/admin/MobileLogin";
import NoEmail from "@/components/admin/NoEmail";
import Payments from "@/components/admin/Payments";
import RiderFiles from "@/components/admin/RiderFiles";
import DocumentsCard from "@/components/DocumentsCard";
import KycReport, { type KycResult } from "@/components/KycReport";
import { KYC_FAILED, KycStatusPill } from "@/components/KycStatusPill";
import RiderStatusPill from "@/components/RiderStatusPill";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { dueText, rupees } from "@/lib/payments";
import { prettyPhone } from "@/lib/phone";
import { isRefunded } from "@/lib/riderSteps";
import { cn } from "@/lib/utils";
import { hasEmail, isSamePerson, login, price, when, type Action, type Rider, type SamePerson } from "@/components/admin/riders";

type RiderDocument = {
  type: string;
  path: string;
  status: string;
  reason: string | null;
  uploaded_at: string;
  url: string | null;
  is_pdf: boolean;
};

const DOCUMENT_NAMES: Record<string, string> = {
  company_id: "Work proof",
  gig_profile: "Delivery app profile",
  address_proof: "Current address proof",
};
const DOCUMENT_PILL: Record<string, string> = { approved: "Approved", pending: "In Review", rejected: "Declined" };

/** ok: done. you: our team has to act. rider: waiting for the rider. bad: something failed. */
type State = "ok" | "you" | "rider" | "bad";
type Item = { title: string; state: State; note: string; tab?: string };
const ICONS = {
  ok: [Check, "bg-green-600 text-white"],
  you: [Clock, "bg-orange-500 text-white"],
  rider: [Circle, "bg-muted text-muted-foreground"],
  bad: [X, "bg-red-600 text-white"],
} as const;

function checklist(r: Rider): Item[] {
  const kyc = r.kyc_status ?? "Not Started";
  const due = (r.first_due ?? 0) - r.paid_total;
  const items: Item[] = [
    {
      title: "ID check",
      tab: "papers",
      ...(kyc === "Approved"
        ? { state: "ok" as const, note: r.verified_in_person ? "Verified in person" : "Passed" }
        : kyc === "In Review"
          ? { state: "you" as const, note: "Waiting for you to check" }
          : KYC_FAILED.includes(kyc)
            ? { state: "bad" as const, note: r.kyc_reason ?? kyc }
            : { state: "rider" as const, note: "Waiting for the rider" }),
    },
    {
      title: "Documents",
      tab: "papers",
      ...({
        approved: { state: "ok" as const, note: r.verified_in_person ? "Verified in person" : "Approved" },
        pending: { state: "you" as const, note: "Waiting for you to check" },
        rejected: { state: "bad" as const, note: "Rejected. Waiting for a new file" },
      }[r.documents_status] ?? { state: "rider" as const, note: r.verified_in_person ? "Phone and emergency contact still needed" : "Waiting for the rider" }),
    },
  ];
  items.push({
    title: "First payment",
    tab: "payments",
    ...(isRefunded(r)
      ? { state: "bad" as const, note: `${rupees(r.refunded_total)} refunded in full. Nothing is owed` }
      : r.first_paid
      ? { state: "ok" as const, note: `${rupees(r.paid_total + r.refunded_total)} received${r.refunded_total ? `, ${rupees(r.refunded_total)} refunded` : ""}` }
      : r.payment_claimed
        ? { state: "you" as const, note: "The rider says they paid. Check your bank" }
        : r.payment_blocked
          ? { state: "bad" as const, note: "On hold" }
          : { state: "rider" as const, note: r.can_pay ? `${rupees(due)} due` : "Can pay after the steps above" }),
  });
  if (r.started_on && (r.next_due || r.payment_claimed)) {
    const late = r.days_late ?? 0;
    items.push({
      title: "Monthly rent",
      tab: "payments",
      ...(r.payment_claimed
        ? { state: "you" as const, note: "The rider says they paid. Check your bank" }
        : { state: late > 0 ? ("bad" as const) : ("rider" as const), note: `${rupees(r.rent_due ?? 0)} ${dueText(late)}` }),
    });
  }
  return items;
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <dt className="shrink-0 text-muted-foreground">{name}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{children}</dd>
    </div>
  );
}

const Phone = ({ number }: { number: string | null }) =>
  number ? <a className="text-primary hover:underline" href={`tel:${number.replace(/[^0-9+]/g, "")}`}>{number}</a> : <>Not given</>;

const failed = (e: unknown) => toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });

/** Everything about one rider. Give it the rider's id as `key`, so nothing carries over to the next one. */
export default function RiderPanel({ rider, matches, knows, open, run, ask, load }: {
  rider: Rider;
  matches: SamePerson[];
  /** Whether that account is in the list, so it can be opened. */
  knows: (id: string) => boolean;
  open: (id: string) => void;
  run: (body: Action, done: string) => Promise<void>;
  ask: (question: { text: string; body: Action; done: string }) => void;
  load: () => Promise<void>;
}) {
  const [tab, setTab] = useState("summary");
  const [report, setReport] = useState<KycResult | null>();
  const [reportLoading, setReportLoading] = useState(false);
  const [docs, setDocs] = useState<RiderDocument[]>();
  const [rejecting, setRejecting] = useState<string>();
  const [refusing, setRefusing] = useState(false);
  const [why, setWhy] = useState("");
  const [filling, setFilling] = useState(false);
  const [newEmail, setNewEmail] = useState(hasEmail(rider) ? rider.login_email : "");

  const items = checklist(rider);
  const complete = items.every((i) => i.state === "ok");
  const person = matches.filter(isSamePerson);
  const device = matches.filter((m) => !isSamePerson(m));

  async function showDocuments() {
    try {
      setDocs((await call<{ documents: RiderDocument[] }>({ action: "view_documents", user_id: rider.user_id })).documents);
    } catch (e) {
      failed(e);
    }
  }

  async function showReport() {
    setReportLoading(true);
    try {
      setReport((await call<{ kyc: KycResult | null }>({ action: "view_kyc", user_id: rider.user_id })).kyc);
    } catch (e) {
      failed(e);
    }
    setReportLoading(false);
  }

  // What is already open loads again when the rider sends something new.
  useEffect(() => {
    if (docs) void showDocuments();
    if (report) void showReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rider.version]);

  function go(next: string) {
    setTab(next);
    if (next === "papers" && !docs) void showDocuments();
  }

  async function review(d: RiderDocument, value: "approved" | "rejected", reason?: string) {
    await run(
      { action: "review_document", user_id: rider.user_id, type: d.type, path: d.path, value, reason },
      value === "approved" ? "Document approved" : hasEmail(rider) ? "Document rejected, and the rider was emailed" : "Document rejected. The rider has no email, so tell them yourself",
    );
    setRejecting(undefined);
    await showDocuments();
  }

  async function decide(value: "approved" | "rejected", reason?: string) {
    try {
      const { emailed } = await call<{ emailed: boolean }>({ action: "set_decision", user_id: rider.user_id, value, reason });
      toast(
        emailed
          ? { title: `Rider ${value}, and emailed` }
          : !hasEmail(rider)
          ? { title: `Rider ${value}`, description: "They have no email, so tell them yourself." }
          : { title: `Rider ${value}, but the email did not go out`, description: "Please contact them yourself.", variant: "destructive" },
      );
      setRefusing(false);
    } catch (e) {
      failed(e);
    }
    await load();
  }

  const account = (m: SamePerson) =>
    knows(m.other_id) ? (
      <button type="button" className="break-all text-left font-medium text-primary hover:underline" onClick={() => open(m.other_id)}>{prettyPhone(m.other_email)}</button>
    ) : (
      <span className="break-all font-medium">{prettyPhone(m.other_email)}</span>
    );

  // Every tab stays in the page while hidden, so switching never loses something half typed.
  const pane = "mt-0 space-y-6 data-[state=inactive]:hidden";

  return (
    <Tabs value={tab} onValueChange={go} className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="space-y-4 border-b px-5 pb-3 pt-5 md:px-6">
        <DialogHeader className="space-y-2 pr-8 text-left">
          <DialogTitle className="break-all">{login(rider)}{!hasEmail(rider) && <NoEmail />}</DialogTitle>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <RiderStatusPill rider={rider} />
            <DialogDescription>Joined {when(rider.signed_up_at)}</DialogDescription>
          </div>
        </DialogHeader>
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList>
            <TabsTrigger value="summary">Summary</TabsTrigger>
            <TabsTrigger value="papers">ID and documents</TabsTrigger>
            <TabsTrigger value="payments">Payments</TabsTrigger>
            <TabsTrigger value="scooter">Scooter</TabsTrigger>
            <TabsTrigger value="account">Account</TabsTrigger>
          </TabsList>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-6">
        <TabsContent forceMount value="summary" className={pane}>
          {person.length > 0 && (
            <div className="space-y-1 rounded-md bg-destructive/10 p-3">
              <div className="font-semibold">Same person as another account</div>
              {person.map((m) => (
                <p key={m.other_id}>
                  {account(m)}{" "}
                  <span className="text-muted-foreground">
                    {[m.same_id && "same ID", m.face_percent !== null && `face ${m.face_percent}% alike`].filter(Boolean).join(", ")}
                  </span>
                </p>
              ))}
            </div>
          )}

          <ul className="divide-y rounded-lg border">
            {items.map((item) => {
              const [Icon, color] = ICONS[item.state];
              const row = (
                <>
                  <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", color)}><Icon aria-hidden className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{item.title}</span>
                    <span className={cn("block break-words", item.state === "you" ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>{item.note}</span>
                  </span>
                </>
              );
              return (
                <li key={item.title}>
                  {item.tab ? (
                    <button type="button" className="flex w-full items-center gap-3 p-3 text-left hover:bg-accent" onClick={() => go(item.tab!)}>
                      {row}
                      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </button>
                  ) : <div className="flex items-center gap-3 p-3">{row}</div>}
                </li>
              );
            })}
          </ul>

          <div className="space-y-3 rounded-lg border p-4">
            <div className="font-medium">
              {{ approved: "You approved this rider", rejected: "You rejected this rider" }[rider.decision ?? ""] ?? "Your decision"}
            </div>
            {rider.decision === "rejected" ? (
              <p className="whitespace-pre-wrap break-words text-muted-foreground">
                Reason given: {rider.decision_reason}.{" "}
                {rider.paid_total > 0 ? `Refund them ${rupees(rider.paid_total)}, then record it under Payments. A refund made in Cashfree records itself.` : rider.refunded_total > 0 ? `You refunded them ${rupees(rider.refunded_total)}.` : "Nothing to refund."}
              </p>
            ) : !complete && !isRefunded(rider) && rider.decision !== "approved" && (
              <p className="text-muted-foreground">You can approve once everything above is green.</p>
            )}
            {rider.verified_in_person ? (
              <p className="text-muted-foreground">
                You verified this rider in person.{" "}
                {!rider.decision && (
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => void run({ action: "set_verified_in_person", user_id: rider.user_id, value: false }, "Undone. The online checks count again")}
                  >
                    Undo
                  </button>
                )}
              </p>
            ) : !rider.decision && items.slice(0, 2).some((i) => i.state !== "ok") && (
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    text: `Did you check ${login(rider)}'s ID, work proof, and driving licence if their scooter needs one, in person? They can then pay without the online ID check or uploads.`,
                    body: { action: "set_verified_in_person", user_id: rider.user_id, value: true },
                    done: "Verified in person",
                  })
                }
              >
                I verified them in person
              </Button>
            )}
            {isRefunded(rider) && (
              <div className="space-y-2">
                <p className="text-muted-foreground">
                  They got everything back, so this subscription is closed. {rider.decision === "rejected" ? "They cannot subscribe again unless you let them." : "They can subscribe again from their profile, or you can open it for them."}
                </p>
                <Button
                  variant="outline"
                  onClick={() =>
                    ask({
                      text: `Let ${login(rider)} pay again? Your last decision is cleared, and their profile asks for the first payment. Old payments and invoices stay listed.`,
                      body: { action: "reopen_payment", user_id: rider.user_id },
                      done: "They can pay again",
                    })
                  }
                >
                  Let them pay again
                </Button>
              </div>
            )}
            {rider.decision === "approved" && !isRefunded(rider) && <Delivery key={rider.started_on} rider={rider} run={run} load={load} />}
            {refusing ? (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void decide("rejected", why);
                }}
              >
                <Label htmlFor="reject-comments">Comments for the rider</Label>
                <Textarea
                  id="reject-comments"
                  placeholder={`Why you are rejecting them. They ${hasEmail(rider) ? "get this by email and " : ""}see it on their account.`}
                  rows={4}
                  autoFocus
                  required
                  maxLength={2000}
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="destructive">{hasEmail(rider) ? "Reject and email rider" : "Reject rider"}</Button>
                  <Button type="button" variant="outline" onClick={() => setRefusing(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2">
                {rider.decision !== "approved" && (
                  <Button variant="hero" disabled={!complete} onClick={() => void decide("approved")}>{hasEmail(rider) ? "Approve and email rider" : "Approve rider"}</Button>
                )}
                {rider.decision !== "rejected" && !rider.started_on && (
                  <Button variant="outline" onClick={() => { setWhy(""); setRejecting(undefined); setRefusing(true); }}>Reject rider</Button>
                )}
              </div>
            )}
          </div>

          {/* Once they are approved, the delivery form above says it instead. */}
          {!rider.has_licence && rider.kyc_status === "Approved" && (rider.decision !== "approved" || rider.started_on) && (
            <button type="button" className="w-full rounded-md bg-orange-500/10 p-3 text-left hover:bg-orange-500/20" onClick={() => go("papers")}>
              <span className="font-medium">No driving licence.</span> Low-speed scooter only, under 25 km/h.
            </button>
          )}

          {rider.plan && (
            <dl className="divide-y">
              <Fact name="Phone"><Phone number={rider.phone} /></Fact>
              <Fact name="Emergency contact">{rider.emergency_name ?? "Not given"}<br /><Phone number={rider.emergency_phone} /></Fact>
              {rider.first_month !== null && (
                <Fact name="Price">
                  {price(rider)}<br />
                  <span className="font-normal text-muted-foreground">{rupees(rider.fee)} onboarding fee{!!rider.fee_off && ` after ${rupees(rider.fee_off)} off`}{!!rider.bill_off && `, ${rupees(rider.bill_off)} off the first bill`}{rider.coupon_code && `, code ${rider.coupon_code}`}</span>
                </Fact>
              )}
            </dl>
          )}
        </TabsContent>

        <TabsContent forceMount value="papers" className={pane}>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-semibold">ID check</h3>
              <KycStatusPill status={rider.kyc_status ?? "Not Started"} />
              <Button variant="outline" size="sm" className="ml-auto" disabled={reportLoading} onClick={() => (report ? setReport(undefined) : void showReport())}>
                {reportLoading ? "Loading…" : report ? "Hide report" : "See report"}
              </Button>
            </div>
            {rider.kyc_reason && <p className="text-muted-foreground">{rider.kyc_reason}</p>}
            {report === null && <p className="text-muted-foreground">This rider has not started the ID check.</p>}
            {report && <KycReport result={report} />}
            {rider.verified_in_person ? <p className="text-muted-foreground">You verified this rider in person.</p> : <details>
              <summary className="cursor-pointer text-muted-foreground">Change the result yourself</summary>
              <div className="pt-2">
                <Select
                  value={rider.kyc_status ?? "Not Started"}
                  onValueChange={(value) =>
                    ask({
                      text: `Set the ID check for ${login(rider)} to "${value}"? This overrides Didit's result.`,
                      body: { action: "set_kyc", user_id: rider.user_id, value },
                      done: "ID check updated",
                    })
                  }
                >
                  <SelectTrigger aria-label="ID check result" className="w-44"><SelectValue placeholder={rider.kyc_status} /></SelectTrigger>
                  <SelectContent>
                    {[...new Set(["Not Started", "In Review", "Approved", "Declined", rider.kyc_status ?? "Not Started"])].map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </details>}
          </section>

          <section className="flex items-center justify-between gap-4 border-t pt-5">
            <div>
              <Label htmlFor="has-licence" className="font-semibold leading-5">Has a driving licence</Label>
              <p className="text-muted-foreground">{rider.has_licence ? "Can ride any scooter." : "Low-speed scooter only, under 25 km/h."} Turn it on only after you have seen the licence.</p>
            </div>
            <Switch
              id="has-licence"
              checked={rider.has_licence}
              onCheckedChange={(value) =>
                void run({ action: "set_licence", user_id: rider.user_id, value }, value ? "Licence recorded" : "Low-speed scooter only")
              }
            />
          </section>

          <section className="space-y-3 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold">Documents</h3>
              <Button variant="outline" size="sm" aria-expanded={filling} onClick={() => setFilling(!filling)}>
                {filling ? "Close the form" : "Fill in for this rider"}
              </Button>
            </div>
            {filling && (
              <DocumentsCard
                userId={rider.user_id}
                version={rider.version}
                team={call}
                onChange={() => {
                  void load();
                  void showDocuments();
                }}
              />
            )}
            {docs?.length === 0 && <p className="text-muted-foreground">Nothing uploaded yet.</p>}
            {docs?.map((d) => (
              <div key={d.path} className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{DOCUMENT_NAMES[d.type]}</span>
                  <KycStatusPill status={DOCUMENT_PILL[d.status]} />
                  <span className="text-xs text-muted-foreground">Sent {when(d.uploaded_at)}</span>
                </div>
                {d.url ? (
                  <a href={d.url} target="_blank" rel="noopener noreferrer" className="block text-primary hover:underline">
                    {d.is_pdf ? "Open PDF" : (
                      <img src={d.url} alt={DOCUMENT_NAMES[d.type]} className="max-h-72 rounded-md border bg-muted object-contain" />
                    )}
                  </a>
                ) : <p>The file could not be opened.</p>}
                {d.reason && <p className="text-muted-foreground">Reason given: {d.reason}</p>}
                {rejecting === d.path ? (
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void review(d, "rejected", why);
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
                    <Button type="submit" variant="destructive">{hasEmail(rider) ? "Reject and email rider" : "Reject rider"}</Button>
                    <Button type="button" variant="outline" onClick={() => setRejecting(undefined)}>Cancel</Button>
                  </form>
                ) : (
                  <div className="flex gap-2">
                    {d.status !== "approved" && <Button variant="hero" onClick={() => void review(d, "approved")}>Approve</Button>}
                    {d.status !== "rejected" && (
                      <Button variant="outline" onClick={() => { setWhy(""); setRefusing(false); setRejecting(d.path); }}>Reject</Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </section>
        </TabsContent>

        <TabsContent forceMount value="payments" className={pane}>
          <Payments userId={rider.user_id} hasEmail={hasEmail(rider)} version={rider.version} due={rider.first_due} paid={rider.paid_total} firstPaid={rider.first_paid} rent={rider.next_due ? `Rent of ${rupees(rider.rent_due ?? 0)} is ${dueText(rider.days_late ?? 0)}.` : undefined} onChange={load} />
          <div className="flex items-center justify-between gap-4 border-t pt-5">
            <Label htmlFor="block-payment" className="leading-5">Stop this rider from paying</Label>
            <Switch
              id="block-payment"
              checked={rider.payment_blocked}
              onCheckedChange={(value) =>
                void run({ action: "set_payment_blocked", user_id: rider.user_id, value }, value ? "Payment blocked" : "Payment allowed again")
              }
            />
          </div>
        </TabsContent>

        <TabsContent forceMount value="scooter" className={pane}>
          <Handover userId={rider.user_id} version={rider.version} note={rider.handover_note} onSaved={load} />
          <div className="border-t pt-5"><RiderFiles userId={rider.user_id} version={rider.version} /></div>
        </TabsContent>

        <TabsContent forceMount value="account" className={pane}>
          <dl className="divide-y">
            <Fact name="Joined">{when(rider.signed_up_at)}</Fact>
            <Fact name="Last sign-in">{when(rider.last_sign_in_at)}</Fact>
          </dl>
          {device.length > 0 && (
            <div className="space-y-1 rounded-md bg-muted p-3">
              <div className="font-medium">Also used on the same phone or computer</div>
              {device.map((m) => <p key={m.other_id}>{account(m)}</p>)}
            </div>
          )}
          {!hasEmail(rider) && <MobileLogin rider={rider} ask={ask} />}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              ask({
                text: hasEmail(rider)
                  ? `Change the login email from ${login(rider)} to ${newEmail}? They must use the new one from now on.`
                  : `Add ${newEmail} to ${login(rider)}? No code is sent to check it, so make sure it is theirs. Their bills go there from now on.`,
                body: { action: "set_email", user_id: rider.user_id, value: newEmail },
                done: hasEmail(rider) ? "Login email changed" : "Email added",
              });
            }}
          >
            <Label htmlFor="new-email">{hasEmail(rider) ? "Login email" : "Add their email"}</Label>
            <div className="flex gap-2">
              <Input id="new-email" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
              <Button type="submit" variant="outline" disabled={newEmail.trim() === rider.login_email}>{hasEmail(rider) ? "Change" : "Add"}</Button>
            </div>
          </form>
          <div className="flex flex-wrap gap-2">
            {hasEmail(rider) && <Button
              variant="outline"
              onClick={() =>
                ask({
                  text: `Email a password reset link to ${login(rider)}?`,
                  body: { action: "reset_password", user_id: rider.user_id },
                  done: "Reset link sent",
                })
              }
            >
              Send password reset
            </Button>}
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  text: rider.login_blocked
                    ? `Let ${login(rider)} sign in again?`
                    : `Stop ${login(rider)} from signing in? You can undo this here.`,
                  body: { action: "set_blocked", user_id: rider.user_id, value: !rider.login_blocked },
                  done: rider.login_blocked ? "Login unblocked" : "Login blocked",
                })
              }
            >
              {rider.login_blocked ? "Unblock login" : "Block login"}
            </Button>
          </div>
        </TabsContent>
      </div>
    </Tabs>
  );
}
