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

export const rupees = (n: number | null) => `₹${(n ?? 0).toLocaleString("en-IN")}`;
export const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { dateStyle: "medium" });
