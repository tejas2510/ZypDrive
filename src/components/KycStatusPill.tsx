import { KYC_FAILED } from "@/lib/riderStatus";
import { cn } from "@/lib/utils";

export const KYC_LOCKED = ["In Review", "Approved"];
export { KYC_FAILED };

const kindOf = (status: string) =>
  status === "Approved" ? "ok" : status === "In Review" ? "review" : KYC_FAILED.includes(status) ? "fail" : "pending";
export const kycLabel = (status: string) =>
  ({ ok: "Verified", review: "Under review", fail: "Action needed", pending: "Pending" })[kindOf(status)];

export function KycStatusPill({ status }: { status: string }) {
  const kind = kindOf(status);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold",
        kind === "ok" && "bg-success/15 text-success",
        kind === "review" && "bg-warning/15 text-warning",
        kind === "fail" && "bg-destructive/15 text-destructive",
        kind === "pending" && "bg-muted text-muted-foreground",
      )}
    >
      {kycLabel(status)}
    </span>
  );
}
