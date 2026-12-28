-- Low-speed scooters need no RTO registration and no driving licence. Riders without a licence can pass the ID check with only
-- their Aadhaar, so the team has to see who may ride an RTO-registered scooter.
ALTER TABLE public.rider_payments ADD COLUMN has_licence boolean; -- set by the team; empty means go by the ID check

-- The same as before, with has_licence.
CREATE OR REPLACE VIEW public.riders WITH (security_invoker = true) AS
SELECT
  s.*,
  coalesce(
    s.kyc_status = 'Approved'
      AND s.documents_status IN ('pending', 'approved')
      AND NOT s.payment_blocked
      AND s.decision IS DISTINCT FROM 'rejected'
      AND NOT m.first_paid,
    false) AS can_pay,
  m.first_paid,
  m.paid_total,
  EXISTS (SELECT 1 FROM public.payment_claims q WHERE q.user_id = s.user_id AND q.status = 'pending') AS payment_claimed,
  (SELECT q.started_on FROM public.rider_payments q WHERE q.user_id = s.user_id) AS started_on,
  g.first_gst,
  g.later_gst,
  m.first_due,
  (SELECT pp.fee FROM public.plan_prices(s.plan) pp) - s.fee AS fee_off, -- already taken off fee
  coalesce((SELECT q.verified_in_person FROM public.rider_payments q WHERE q.user_id = s.user_id), false) AS verified_in_person,
  -- Our team's own answer comes first. Without one, only a licence that passed the online ID check counts.
  coalesce(
    (SELECT q.has_licence FROM public.rider_payments q WHERE q.user_id = s.user_id),
    (SELECT k.status = 'Approved' AND k.decision->'id_verifications' @> '[{"document_type": "Driver''s License", "status": "Approved"}]'
     FROM public.kyc_verifications k WHERE k.user_id = s.user_id),
    false) AS has_licence
FROM (
  SELECT
    u.id AS user_id,
    u.email AS login_email,
    u.created_at AS signed_up_at,
    u.last_sign_in_at,
    coalesce(u.banned_until > now(), false) AS login_blocked,
    -- The team saw the person and their papers, so the online check and the uploads are not needed.
    CASE WHEN p.verified_in_person THEN 'Approved' ELSE k.status END AS kyc_status,
    CASE WHEN NOT coalesce(p.verified_in_person, false) THEN k.reason END AS kyc_reason,
    r.plan,
    r.phone,
    r.emergency_name,
    r.emergency_phone,
    CASE
      WHEN r.phone IS NULL THEN 'missing'
      WHEN p.verified_in_person THEN 'approved'
      WHEN x.uploaded < cardinality(public.required_documents(r.plan, r.address_differs)) THEN 'missing'
      WHEN x.rejected > 0 THEN 'rejected'
      WHEN x.pending > 0 THEN 'pending'
      ELSE 'approved'
    END AS documents_status,
    coalesce(p.blocked, false) AS payment_blocked,
    p.decision,
    p.decision_reason,
    p.handover_note,
    s.monthly_price,
    s.monthly_price - coalesce(o.amount, 0) AS first_month,
    s.monthly_price - CASE WHEN c.every_month THEN coalesce(o.amount, 0) ELSE 0 END AS later_months,
    s.fee - coalesce(o.fee_off, 0) AS fee, -- the onboarding fee, with its GST already inside
    p.coupon_code
  FROM auth.users u
  LEFT JOIN public.kyc_verifications k ON k.user_id = u.id
  LEFT JOIN public.rider_payments p ON p.user_id = u.id
  LEFT JOIN public.rider_details r ON r.user_id = u.id
  LEFT JOIN LATERAL public.plan_prices(r.plan) s ON true
  LEFT JOIN public.coupons c ON c.code = p.coupon_code
  LEFT JOIN LATERAL (
    SELECT
      CASE WHEN c.applies_to <> 'fee' THEN coalesce(c.rupees_off, round(s.monthly_price * c.percent_off / 100.0)::int) END AS amount,
      -- Never more than the fee itself.
      CASE WHEN c.applies_to <> 'rent' THEN least(coalesce(c.rupees_off, round(s.fee * c.percent_off / 100.0)::int), s.fee) END AS fee_off
  ) o ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*) AS uploaded,
      count(*) FILTER (WHERE rd.status = 'rejected') AS rejected,
      count(*) FILTER (WHERE rd.status = 'pending') AS pending
    FROM public.rider_documents rd
    WHERE rd.user_id = u.id AND rd.type = ANY (public.required_documents(r.plan, r.address_differs))
  ) x ON true
) s
-- Refunds count against what was paid. `settles` is the team accepting a smaller first payment as enough.
CROSS JOIN LATERAL (
  -- On the rent after any discount. The fee already includes its GST.
  SELECT
    round(s.first_month * public.gst_rate() / 100.0)::int AS first_gst,
    round(s.later_months * public.gst_rate() / 100.0)::int AS later_gst
) g
CROSS JOIN LATERAL (
  SELECT
    t.total AS paid_total,
    coalesce(t.due_then, s.first_month + g.first_gst + s.fee) AS first_due,
    t.total > 0 AND (t.settled OR coalesce(t.total >= coalesce(t.due_then, s.first_month + g.first_gst + s.fee), false)) AS first_paid
  FROM (
    SELECT
      coalesce(sum(CASE WHEN y.is_refund THEN -y.amount ELSE y.amount END), 0)::int AS total,
      coalesce(bool_or(y.settles), false) AS settled,
      -- What was due when they paid, so turning GST on or off later never changes who has paid.
      min(y.due_then) FILTER (WHERE y.plan_then = s.plan) AS due_then
    FROM public.payments y
    WHERE y.user_id = s.user_id AND y.removed_at IS NULL
  ) t
) m;
