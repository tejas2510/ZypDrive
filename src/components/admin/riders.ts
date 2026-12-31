import { rupees } from "@/lib/payments";
import { prettyPhone } from "@/lib/phone";

export type Rider = {
  user_id: string;
  /** Goes up with every change to this rider's data. */
  version?: number;
  /** Their mobile number, starting with +, while they have no verified email. */
  login_email: string;
  signed_up_at: string;
  last_sign_in_at: string | null;
  login_blocked: boolean;
  kyc_status: string | null;
  kyc_reason: string | null;
  can_pay: boolean;
  first_paid: boolean;
  payment_claimed: boolean;
  started_on: string | null;
  /** From here to reminded_at: only for riders who have, or had, a scooter. */
  ended_on?: string | null;
  next_due?: string | null;
  days_late?: number | null;
  rent_due?: number;
  monthly?: number;
  reminded_at?: string | null;
  /** What we still hold, after refunds. */
  paid_total: number;
  refunded_total: number;
  payment_blocked: boolean;
  decision: string | null;
  decision_reason: string | null;
  handover_note: string | null;
  first_month: number | null;
  first_due: number | null;
  later_months: number | null;
  fee: number | null;
  fee_off: number | null;
  /** Off the whole first bill, GST included. */
  bill_off: number;
  coupon_code: string | null;
  /** Empty until they fill in their details. */
  plan: string | null;
  phone: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  documents_status: string;
  /** Our team checked them face to face, so the ID check and documents count as passed. */
  verified_in_person: boolean;
  /** Without one they may only ride a low-speed scooter, which needs no RTO registration. */
  has_licence: boolean;
};

/** Another account Didit matched to this rider. face_percent is null when the faces were not matched. */
export type SamePerson = {
  user_id: string;
  other_id: string;
  other_email: string;
  same_id: boolean;
  face_percent: number | null;
  same_device: boolean;
};

export type Action = {
  action: string;
  user_id?: string;
  value?: string | boolean;
  type?: string;
  path?: string;
  reason?: string;
};

export const hasEmail = (r: Rider) => r.login_email.includes("@");
/** What the rider signs in with, easy to read. */
export const login = (r: Rider) => prettyPhone(r.login_email);

/** Opens WhatsApp with the message ready. The team presses send. */
export function whatsapp(r: Rider, text: string) {
  const digits = (r.phone ?? r.login_email).replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits.replace(/^0(?=\d{10}$)/, "91");
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

export const price = (r: Rider) => {
  return r.first_month === r.later_months ? `${rupees(r.later_months)} a month` : `${rupees(r.first_month)} first month, then ${rupees(r.later_months)}`;
};

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";

// A shared phone alone can be a family or a friend.
export const isSamePerson = (m: SamePerson) => m.same_id || m.face_percent !== null;
