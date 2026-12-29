import { locale, t } from "@/i18n";

export type Payment = {
  id: string;
  amount: number;
  is_refund: boolean;
  purpose: string;
  method: string;
  reference: string | null;
  paid_on: string;
};

export const PURPOSES: Record<string, string> = { first: "First month and onboarding fee", rent: "Monthly rent", other: "Other" };
export const METHODS: Record<string, string> = { upi: "UPI", bank: "Bank transfer", cash: "Cash", online: "Card or net banking" };

/** Whole rupees stay whole. Half of an odd GST amount shows as ₹187.50. */
export const rupees = (n: number | null) =>
  `₹${(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n ?? 0) ? 0 : 2 })}`;
export const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(locale(), { dateStyle: "medium" });

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** The latest day a refund should arrive. Cashfree says 5 working days for UPI, and up to 10 for cards and net banking. */
export function arrivesBy(p: Pick<Payment, "method" | "paid_on">): string | null {
  if (p.method === "cash") return null;
  const date = new Date(`${p.paid_on}T00:00:00Z`);
  for (let left = p.method === "online" ? 10 : 5; left > 0; ) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() % 6 !== 0) left--;
  }
  return date.toISOString().slice(0, 10);
}

/** Saves a PDF the server sent as base64. */
export function savePdf({ name, pdf }: { name: string; pdf: string }) {
  const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** "5 days late", "due today" or "due in 3 days". */
export const dueText = (daysLate: number) => {
  const n = Math.abs(daysLate);
  if (daysLate === 0) return t("due today");
  return t(daysLate > 0 ? (n === 1 ? "{n} day late" : "{n} days late") : n === 1 ? "due in {n} day" : "due in {n} days", { n });
};
