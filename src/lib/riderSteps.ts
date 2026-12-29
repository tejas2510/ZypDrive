import type { Database } from "@/integrations/supabase/types";

export type Progress = Database["public"]["Functions"]["my_progress"]["Returns"][number];
export type Step = "kyc" | "details" | "kyc-wait" | "pay" | "check" | "done" | "rejected" | "refunded";

const IN = ["pending", "approved"];

/** They got everything back, and have no scooter. Then nothing is owed until they subscribe again. */
export const isRefunded = (p: { first_paid?: boolean; paid_total: number; started_on?: string | null }) => !!p.first_paid && p.paid_total <= 0 && !p.started_on;

/** The one thing to show a rider now. */
export function currentStep(p: Progress): Step {
  if (p.decision === "rejected") return "rejected";
  if (isRefunded(p)) return "refunded";
  if (p.decision === "approved") return "done";
  const kyc = p.kyc_status ?? "Not Started";
  if (kyc !== "Approved" && kyc !== "In Review") return "kyc";
  if (!IN.includes(p.documents_status)) return "details";
  if (kyc === "In Review") return "kyc-wait";
  return p.first_paid || p.payment_claimed ? "check" : "pay";
}

/** Position for "Step 2 of 4". */
export function stepPosition(p: Progress): { at: number; of: number } | null {
  const order: Step[] = ["kyc", "details", "pay", "check"];
  const step = currentStep(p);
  // A result we are still waiting for counts as the ID check.
  const at = order.indexOf(step === "kyc-wait" ? "kyc" : step);
  return at < 0 ? null : { at: at + 1, of: order.length };
}
