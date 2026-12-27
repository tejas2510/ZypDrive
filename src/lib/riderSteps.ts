import type { Database } from "@/integrations/supabase/types";

export type Progress = Database["public"]["Functions"]["my_progress"]["Returns"][number];
export type Step = "kyc" | "details" | "email" | "kyc-wait" | "pay" | "check" | "done" | "rejected";

const IN = ["pending", "approved"];

/** The one thing to show a rider now. */
export function currentStep(p: Progress): Step {
  if (p.decision === "rejected") return "rejected";
  if (p.decision === "approved") return "done";
  const kyc = p.kyc_status ?? "Not Started";
  if (kyc !== "Approved" && kyc !== "In Review") return "kyc";
  if (!IN.includes(p.documents_status)) return "details";
  if (p.plan !== "gig" && !IN.includes(p.work_email_status ?? "")) return "email";
  if (kyc === "In Review") return "kyc-wait";
  return p.first_paid || p.payment_claimed ? "check" : "pay";
}

/** Position for "Step 2 of 4". Gig riders have no work email step. */
export function stepPosition(p: Progress): { at: number; of: number } | null {
  const order: Step[] = p.plan === "gig" ? ["kyc", "details", "pay", "check"] : ["kyc", "details", "email", "pay", "check"];
  const step = currentStep(p);
  // A result we are still waiting for counts as the ID check.
  const at = order.indexOf(step === "kyc-wait" ? "kyc" : step);
  return at < 0 ? null : { at: at + 1, of: order.length };
}
