import { rupees } from "@/lib/payments";

export type Rider = {
  user_id: string;
  /** Goes up with every change to this rider's data. */
  version?: number;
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
  first_gst: number | null;
  later_gst: number | null;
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

export const price = (r: Rider) => {
  const first = (r.first_month ?? 0) + (r.first_gst ?? 0);
  const later = (r.later_months ?? 0) + (r.later_gst ?? 0);
  return (first === later ? `${rupees(first)} a month` : `${rupees(first)} first month, then ${rupees(later)}`) + (r.later_gst ? " with GST" : "");
};

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";

// A shared phone alone can be a family or a friend.
export const isSamePerson = (m: SamePerson) => m.same_id || m.face_percent !== null;
