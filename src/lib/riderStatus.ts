export type RiderState = {
  kyc_status: string | null;
  plan: string | null;
  documents_status: string;
  work_email_status: string | null;
  decision: string | null;
  payment_blocked: boolean;
  first_paid?: boolean;
  payment_claimed?: boolean;
};
export type RiderStatus = { color: "red" | "yellow" | "orange" | "green"; label: string };

export const KYC_FAILED = ["Declined", "Resubmitted", "Expired", "Kyc Expired", "Abandoned"];
const HANDED_IN = ["pending", "approved"];

/** One status for the whole application. Only a person on our team can turn it green. */
export function riderStatus(r: RiderState): RiderStatus {
  if (r.decision === "approved") return { color: "green", label: "Approved" };
  if (r.decision === "rejected") return { color: "red", label: "Rejected" };
  const kyc = r.kyc_status ?? "Not Started";
  if (KYC_FAILED.includes(kyc) || r.documents_status === "rejected") return { color: "red", label: "Action needed" };
  const everythingIn =
    kyc === "Approved" &&
    HANDED_IN.includes(r.documents_status) &&
    (r.plan === "gig" || HANDED_IN.includes(r.work_email_status ?? ""));
  if (everythingIn) {
    return { color: "orange", label: r.first_paid || r.payment_claimed ? "Paid, waiting for our check" : r.payment_blocked ? "Payment on hold" : "Ready to pay" };
  }
  if (kyc === "Not Started" && !r.plan && !r.work_email_status) return { color: "red", label: "Not verified" };
  return { color: "yellow", label: "In progress" };
}
