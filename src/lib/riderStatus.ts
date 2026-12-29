import { isRefunded } from "@/lib/riderSteps";

export type RiderState = {
  kyc_status: string | null;
  /** Empty until they fill in their details. */
  plan: string | null;
  documents_status: string;
  decision: string | null;
  payment_blocked: boolean;
  first_paid?: boolean;
  paid_total: number;
  payment_claimed?: boolean;
  started_on?: string | null;
  ended_on?: string | null;
  rent_due?: number | null;
  days_late?: number | null;
};
export type RiderStatus = { color: "red" | "yellow" | "orange" | "green"; label: string };

export const KYC_FAILED = ["Declined", "Resubmitted", "Expired", "Kyc Expired", "Abandoned"];
const HANDED_IN = ["pending", "approved"];

/** One status for the whole application. Only a person on our team can turn it green. */
export function riderStatus(r: RiderState): RiderStatus {
  if (r.decision !== "rejected" && isRefunded(r)) return { color: "yellow", label: "Refunded" };
  if (r.decision === "approved") {
    if (r.payment_claimed) return { color: "orange", label: "Paid, waiting for our check" };
    if (r.rent_due && (r.days_late ?? 0) > 0) return { color: "red", label: "Rent late" };
    if (r.ended_on) return { color: "yellow", label: "Scooter returned" };
    return { color: "green", label: r.started_on ? "Riding" : "Approved" };
  }
  if (r.decision === "rejected") return { color: "red", label: "Rejected" };
  const kyc = r.kyc_status ?? "Not Started";
  if (KYC_FAILED.includes(kyc) || r.documents_status === "rejected") return { color: "red", label: "Action needed" };
  const everythingIn = kyc === "Approved" && HANDED_IN.includes(r.documents_status);
  if (everythingIn) {
    return { color: "orange", label: r.first_paid || r.payment_claimed ? "Paid, waiting for our check" : r.payment_blocked ? "Payment on hold" : "Ready to pay" };
  }
  if (kyc === "Not Started" && !r.plan) return { color: "red", label: "Not verified" };
  return { color: "yellow", label: "In progress" };
}
