export type Payment = {
  id: string;
  amount: number;
  is_refund: boolean;
  purpose: string;
  method: string;
  reference: string | null;
  paid_on: string;
};

export const PURPOSES: Record<string, string> = { first: "First month and deposit", rent: "Monthly rent", other: "Other" };
export const METHODS: Record<string, string> = { upi: "UPI", bank: "Bank transfer", cash: "Cash" };

/** Whole rupees stay whole. Half of an odd GST amount shows as ₹187.50. */
export const rupees = (n: number | null) =>
  `₹${(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n ?? 0) ? 0 : 2 })}`;
export const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { dateStyle: "medium" });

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
  const days = n === 1 ? "1 day" : `${n} days`;
  return daysLate > 0 ? `${days} late` : daysLate === 0 ? "due today" : `due in ${days}`;
};
